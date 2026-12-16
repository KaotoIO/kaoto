/*
    Copyright (C) 2024 Red Hat, Inc.

    Licensed under the Apache License, Version 2.0 (the "License");
    you may not use this file except in compliance with the License.
    You may obtain a copy of the License at

            http://www.apache.org/licenses/LICENSE-2.0

    Unless required by applicable law or agreed to in writing, software
    distributed under the License is distributed on an "AS IS" BASIS,
    WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
    See the License for the specific language governing permissions and
    limitations under the License.
*/
import './datamapper.provider.scss';

import { Alert, AlertActionCloseButton, AlertGroup, AlertVariant } from '@patternfly/react-core';
import { cloneDeep } from 'lodash';
import {
  createContext,
  FunctionComponent,
  PropsWithChildren,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { RelocatedOverridesAlert, UnrestoredOverridesAlert } from '../components/Document/OverrideRestorationAlerts';
import { Loading } from '../components/Loading';
import {
  DEFAULT_DATAMAPPER_SETTINGS,
  IDataMapperSettings,
  IStepSettings,
  IStepSettingsResult,
  SendAlertProps,
} from '../models/datamapper';
import {
  BODY_DOCUMENT_ID,
  DocumentDefinition,
  DocumentDefinitionType,
  DocumentInitializationModel,
  DocumentType,
  IDocument,
  PrimitiveDocument,
} from '../models/datamapper/document';
import { MappingTree, VariableItem } from '../models/datamapper/mapping';
import { IOverrideRestorationReport } from '../models/datamapper/metadata';
import { STANDARD_NAMESPACE_MAP } from '../models/datamapper/standard-namespaces';
import { CanvasView } from '../models/datamapper/view';
import { TargetRenderIndex } from '../models/datamapper/visualization';
import { DataMapperSettingsService } from '../services/datamapper-settings.service';
import { DocumentService } from '../services/document/document.service';
import { DocumentUtilService } from '../services/document/document-util.service';
import { MappingService } from '../services/mapping/mapping.service';
import { MappingSerializerService } from '../services/mapping/mapping-serializer.service';
import { TargetRenderService } from '../services/visualization/target-render.service';

export interface IDataMapperContext {
  isLoading: boolean;
  setIsLoading(isLoading: boolean): void;

  activeView: CanvasView;
  setActiveView(view: CanvasView): void;

  sourceParameterMap: Map<string, IDocument>;
  refreshSourceParameters: () => void;
  deleteSourceParameter: (name: string) => void;
  renameSourceParameter: (oldName: string, newName: string) => void;
  sourceBodyDocument: IDocument;
  targetBodyDocument: IDocument;
  updateDocument: (document: IDocument, definition: DocumentDefinition, previousDocumentReferenceId: string) => void;

  isSourceParametersExpanded: boolean;
  setSourceParametersExpanded: (expanded: boolean) => void;

  mappingTree: MappingTree;
  /** Snapshot of `mappingTree` at the last structural change (node add/remove/move/rename).
   * Stable across value-only updates (e.g. typing an XPath expression), so components that
   * drive expensive rebuilds — such as `TargetPanel`'s `createTree` call — can depend on this
   * instead of `mappingTree` to avoid rebuilding on every keystroke. */
  structuralMappingTree: MappingTree;
  /**
   * The see-through decisions for {@link structuralMappingTree} and the current source documents:
   * which optional guards are absorbed into their field's row, and the target path each item's
   * mapping lines end on. Rebuilt with each structural snapshot and each source change, never per
   * keystroke, so the target tree and the mapping lines agree on which guards are see-through.
   */
  targetRenderIndex: TargetRenderIndex;
  refreshMappingTree(options?: {
    structural?: boolean;
    targetDefinitionType?: DocumentDefinitionType;
    targetDocument?: IDocument;
    dataMapperSettings?: IDataMapperSettings;
  }): void;
  resetMappingTree(): void;
  variables: VariableItem[];

  alerts: SendAlertProps[];
  sendAlert: (alert: SendAlertProps) => void;

  debug: boolean;
  setDebug(debug: boolean): void;

  dataMapperSettings: IDataMapperSettings;
  updateDataMapperSettings(settings: Partial<IDataMapperSettings>): void;
}

export const DataMapperContext = createContext<IDataMapperContext | null>(null);

/**
 * What the host (the Camel model) reports after handling an update: the step settings it ended up with and the
 * problems the user should see. The provider applies `settings` to its own settings state, so the settings UI shows
 * what the model really contains, e.g. a validation toggle that could not be honoured, or a validator step that was
 * added/removed automatically after a target schema change, and turns `warnings` and `error` into alerts.
 * Applying a patch never calls `onUpdateStepSettings` again.
 */
type StepSettingsPatch = IStepSettingsResult | undefined;

const createStepSettingsAlert = (variant: AlertVariant, title: string, description: string): SendAlertProps => ({
  variant,
  title,
  description,
  // Alerts are rendered by key: a stable key keeps one toast's timeout and dismissal from moving to another toast.
  key: `${variant}|${title}|${description}`,
});

const getStepSettingsAlerts = ({ warnings, error }: IStepSettingsResult): SendAlertProps[] => [
  ...warnings.map((warning) => createStepSettingsAlert(AlertVariant.warning, 'DataMapper step warning', warning)),
  ...(error ? [createStepSettingsAlert(AlertVariant.danger, 'Could not update the DataMapper step', error)] : []),
];

/** Appends the alerts that are not displayed yet (same `key`). Pure, so it can run inside a state updater. */
const appendNewAlerts = (shown: SendAlertProps[], added: SendAlertProps[]): SendAlertProps[] => {
  const keys = new Set(shown.map((alert) => alert.key));
  const fresh = added.filter((alert) => {
    if (keys.has(alert.key)) return false;
    keys.add(alert.key);
    return true;
  });
  return fresh.length === 0 ? shown : [...shown, ...fresh];
};

type DataMapperProviderProps = PropsWithChildren & {
  documentInitializationModel?: DocumentInitializationModel;
  onUpdateDocument?: (definition: DocumentDefinition) => StepSettingsPatch | Promise<StepSettingsPatch>;
  onDeleteParameter?: (name: string) => void;
  onRenameParameter?: (oldName: string, newName: string) => void;
  initialXsltFile?: string;
  onUpdateMappings?: (xsltFile: string) => void;
  onUpdateNamespaceMap?: (namespaceMap: Record<string, string>) => void;
  initialStepSettings?: Partial<IStepSettings>;
  onUpdateStepSettings?: (settings: IStepSettings) => StepSettingsPatch | Promise<StepSettingsPatch>;
};

/** Build mutable domain objects before publishing them as React state. */
const createInitialState = (documentInitializationModel?: DocumentInitializationModel, initialXsltFile?: string) => {
  // Documents retain their definitions and wrapper detection updates their metadata. Own a deep
  // copy, including override arrays, so initialization never mutates caller-owned props.
  const initializationModel = cloneDeep(documentInitializationModel);
  const namespaceMap = {
    ...STANDARD_NAMESPACE_MAP,
    ...initializationModel?.namespaceMap,
  };
  const documents = DocumentService.createInitialDocuments(initializationModel, namespaceMap);
  const overrideRestorations = documents?.overrideRestorations ?? [];
  const sourceParameterMap = documents?.sourceParameterMap ?? new Map<string, IDocument>();
  const sourceBodyDocument =
    documents?.sourceBodyDocument ??
    new PrimitiveDocument(
      new DocumentDefinition(DocumentType.SOURCE_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
    );
  const targetBodyDocument =
    documents?.targetBodyDocument ??
    new PrimitiveDocument(
      new DocumentDefinition(DocumentType.TARGET_BODY, DocumentDefinitionType.Primitive, BODY_DOCUMENT_ID),
    );
  const tree = new MappingTree(DocumentType.TARGET_BODY, BODY_DOCUMENT_ID, targetBodyDocument.definitionType);
  tree.namespaceMap = namespaceMap;
  if (!initialXsltFile) {
    DocumentService.registerAllSchemaNamespaces(
      tree.namespaceMap,
      targetBodyDocument,
      sourceBodyDocument,
      sourceParameterMap,
    );
    return {
      sourceParameterMap,
      sourceBodyDocument,
      targetBodyDocument,
      mappingTree: tree,
      dataMapperSettings: DEFAULT_DATAMAPPER_SETTINGS,
      alerts: [] as SendAlertProps[],
      overrideRestorations,
    };
  }

  const { mappingTree, messages, dataMapperSettings } = MappingSerializerService.deserialize(
    initialXsltFile,
    targetBodyDocument,
    tree,
    sourceParameterMap,
  );
  DocumentService.registerAllSchemaNamespaces(
    mappingTree.namespaceMap,
    targetBodyDocument,
    sourceBodyDocument,
    sourceParameterMap,
  );
  return {
    sourceParameterMap,
    sourceBodyDocument,
    targetBodyDocument,
    mappingTree,
    dataMapperSettings,
    alerts: messages,
    overrideRestorations,
  };
};

export const DataMapperProvider: FunctionComponent<DataMapperProviderProps> = ({
  documentInitializationModel,
  onUpdateDocument,
  onDeleteParameter,
  onRenameParameter,
  initialXsltFile,
  onUpdateMappings,
  onUpdateNamespaceMap,
  initialStepSettings,
  onUpdateStepSettings,
  children,
}) => {
  const [initialState] = useState(() => createInitialState(documentInitializationModel, initialXsltFile));
  const [debug, setDebug] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [alerts, setAlerts] = useState<SendAlertProps[]>(initialState.alerts);
  /** Persisted overrides the documents could not restore on open, one report per document. */
  const [overrideRestorations, setOverrideRestorations] = useState(initialState.overrideRestorations);
  const [activeView, setActiveView] = useState<CanvasView>(CanvasView.SOURCE_TARGET);
  const [dataMapperSettings, setDataMapperSettings] = useState<IDataMapperSettings>({
    ...initialState.dataMapperSettings,
    ...initialStepSettings,
  });
  const previousSettings = useRef<IDataMapperSettings | null>(null);
  const dataMapperSettingsRef = useRef(dataMapperSettings);

  /**
   * Single writer for the settings state. Keeps `dataMapperSettingsRef` in step with the state so that
   * `updateDataMapperSettings` can compute `next` from the latest value, even when called more than once
   * before React re-renders. The ref is written here rather than during render.
   */
  const applyDataMapperSettings = useCallback((next: IDataMapperSettings) => {
    dataMapperSettingsRef.current = next;
    setDataMapperSettings(next);
  }, []);

  /**
   * Applies what the host reports back (see {@link StepSettingsPatch}): the settings, when they differ from the
   * current ones, and the warnings and the error as alerts. An alert that is still displayed is not added again.
   * Never calls `onUpdateStepSettings`, so it can not loop. A rejected update is shown as an alert as well.
   * @param hostResult What the host returned for the update
   * @param onRejected Called when the host rejected the update, e.g. to undo an optimistic settings change
   */
  const applyStepSettingsPatch = useCallback(
    (hostResult: StepSettingsPatch | Promise<StepSettingsPatch>, onRejected?: () => void) => {
      Promise.resolve(hostResult)
        .then((patch) => {
          if (!patch) return;
          const current = dataMapperSettingsRef.current;
          const next = DataMapperSettingsService.applyPatch(current, patch.settings);
          if (next !== current) applyDataMapperSettings(next);
          // Not part of the branch above: a result that only carries a warning leaves the settings unchanged.
          const added = getStepSettingsAlerts(patch);
          if (added.length > 0) setAlerts((shown) => appendNewAlerts(shown, added));
        })
        .catch((error: unknown) => {
          console.warn('[DataMapperProvider] Failed to update the step settings:', error);
          const description = error instanceof Error ? error.message : String(error);
          setAlerts((shown) =>
            appendNewAlerts(shown, [
              createStepSettingsAlert(AlertVariant.danger, 'Could not save the change', description),
            ]),
          );
          onRejected?.();
        });
    },
    [applyDataMapperSettings],
  );

  const updateDataMapperSettings = useCallback(
    (settings: Partial<IDataMapperSettings>) => {
      const previous = dataMapperSettingsRef.current;
      const next = DataMapperSettingsService.applyPatch(previous, settings);
      // Side-effect runs outside the setState updater — safe under React StrictMode
      // (updaters must be pure; side-effects in updaters are double-invoked in dev).
      applyStepSettingsPatch(onUpdateStepSettings?.(next), () => {
        // Undo the optimistic change, unless a newer settings change was made in the meantime.
        if (dataMapperSettingsRef.current === next) applyDataMapperSettings(previous);
      });
      applyDataMapperSettings(next);
    },
    [applyDataMapperSettings, applyStepSettingsPatch, onUpdateStepSettings],
  );

  const [sourceParameterMap, setSourceParameterMap] = useState(initialState.sourceParameterMap);
  const [isSourceParametersExpanded, setSourceParametersExpanded] = useState<boolean>(true);
  const [sourceBodyDocument, setSourceBodyDocument] = useState(initialState.sourceBodyDocument);
  const [targetBodyDocument, setTargetBodyDocument] = useState(initialState.targetBodyDocument);
  const [mappingTree, setMappingTree] = useState(initialState.mappingTree);
  const [structuralMappingTree, setStructuralMappingTree] = useState(initialState.mappingTree);
  const latestMappingTree = useRef(initialState.mappingTree);

  /**
   * Single writer for the mapping tree state. Effects run in declaration order within one commit,
   * so an effect declared below another can still close over a `mappingTree` that its sibling has
   * already replaced. Keeping `latestMappingTree` in step means such an effect can serialize the
   * current tree rather than a render-stale snapshot.
   */
  const applyMappingTree = useCallback((tree: MappingTree, options?: { structural?: boolean }) => {
    latestMappingTree.current = tree;
    setMappingTree(tree);
    if (options?.structural) setStructuralMappingTree(tree);
  }, []);

  // Notify the host before child effects can publish subsequent mapping edits.
  useLayoutEffect(() => {
    onUpdateMappings?.(
      MappingSerializerService.serialize(
        initialState.mappingTree,
        initialState.sourceParameterMap,
        initialState.dataMapperSettings,
      ),
    );
    onUpdateNamespaceMap?.(initialState.mappingTree.namespaceMap);
    // Initialization callbacks run once per mount, even when their identities change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshSourceParameters = useCallback(() => {
    setSourceParameterMap(new Map(sourceParameterMap));
  }, [sourceParameterMap]);

  const deleteSourceParameter = useCallback(
    (name: string) => {
      sourceParameterMap.delete(name);
      refreshSourceParameters();
      // The parameter's saved settings go with it, so its report has nothing left to say.
      setOverrideRestorations((reports) =>
        DocumentUtilService.reconcileWithSavedDefinition(reports, DocumentType.PARAM, name, {}),
      );
      onDeleteParameter?.(name);
    },
    [onDeleteParameter, refreshSourceParameters, sourceParameterMap],
  );

  const refreshMappingTree = useCallback(
    (options?: {
      structural?: boolean;
      targetDefinitionType?: DocumentDefinitionType;
      targetDocument?: IDocument;
      dataMapperSettings?: IDataMapperSettings;
    }) => {
      const newMapping = new MappingTree(
        DocumentType.TARGET_BODY,
        BODY_DOCUMENT_ID,
        options?.targetDefinitionType ?? targetBodyDocument.definitionType,
      );
      newMapping.children = mappingTree.children.map((child) => {
        child.parent = newMapping;
        return child;
      });
      newMapping.globalVariables = mappingTree.globalVariables.map((gv) => {
        gv.parent = newMapping;
        return gv;
      });
      newMapping.namespaceMap = mappingTree.namespaceMap;
      // `targetBodyDocument` can be stale here: a caller that just replaced it via
      // setTargetBodyDocument and calls refreshMappingTree synchronously in the same tick (e.g.
      // updateDocument's TARGET_BODY case) won't see the new value in this closure until the next
      // render, same reason targetDefinitionType has its own override above.
      newMapping.targetDocument = options?.targetDocument ?? targetBodyDocument;
      applyMappingTree(newMapping, options);
      const settingsToSerialize = options?.dataMapperSettings ?? dataMapperSettingsRef.current;
      onUpdateMappings?.(MappingSerializerService.serialize(newMapping, sourceParameterMap, settingsToSerialize));
      onUpdateNamespaceMap?.(newMapping.namespaceMap);
    },
    [applyMappingTree, mappingTree, onUpdateMappings, onUpdateNamespaceMap, sourceParameterMap, targetBodyDocument],
  );

  const resetMappingTree = useCallback(() => {
    const newMapping = new MappingTree(DocumentType.TARGET_BODY, BODY_DOCUMENT_ID, targetBodyDocument.definitionType);
    newMapping.namespaceMap = { ...STANDARD_NAMESPACE_MAP };
    DocumentService.registerAllSchemaNamespaces(
      newMapping.namespaceMap,
      targetBodyDocument,
      sourceBodyDocument,
      sourceParameterMap,
    );
    applyMappingTree(newMapping, { structural: true });
    onUpdateMappings?.(
      MappingSerializerService.serialize(newMapping, sourceParameterMap, dataMapperSettingsRef.current),
    );
    onUpdateNamespaceMap?.(newMapping.namespaceMap);
  }, [
    applyMappingTree,
    onUpdateMappings,
    onUpdateNamespaceMap,
    sourceBodyDocument,
    sourceParameterMap,
    targetBodyDocument,
  ]);

  // Re-serialize only when dataMapperSettings actually change (e.g. omitXmlDeclaration toggled).
  useEffect(() => {
    if (isLoading) return;

    // Skip initial setup to prevent serializing immediately on mount
    if (previousSettings.current === null) {
      previousSettings.current = dataMapperSettings;
      return;
    }
    // Only serialize if settings changed, ignoring mappingTree reference changes
    if (previousSettings.current === dataMapperSettings) return;

    const previous = previousSettings.current;
    previousSettings.current = dataMapperSettings;
    // Settings that are not part of the stylesheet (output variable, output validation) need no new XSLT file.
    if (!DataMapperSettingsService.isXslOutputChanged(previous, dataMapperSettings)) return;
    onUpdateMappings?.(
      MappingSerializerService.serialize(latestMappingTree.current, sourceParameterMap, dataMapperSettings),
    );
  }, [dataMapperSettings, isLoading, onUpdateMappings, sourceParameterMap]);

  const renameSourceParameter = useCallback(
    (oldName: string, newName: string) => {
      if (oldName === newName) return;

      // Get the existing document
      const document = sourceParameterMap.get(oldName);
      if (!document) return;

      // Update the document's properties
      DocumentService.renameDocument(document, newName);

      // Update the sourceParameterMap
      sourceParameterMap.delete(oldName);
      sourceParameterMap.set(newName, document);
      refreshSourceParameters();
      setOverrideRestorations((reports) =>
        reports.map((report) =>
          report.documentType === DocumentType.PARAM && report.documentId === oldName
            ? { ...report, documentId: newName }
            : report,
        ),
      );

      // Update mapping tree to reflect the parameter name change
      MappingService.renameParameterInMappings(mappingTree, oldName, newName);
      refreshMappingTree({ structural: true });

      onRenameParameter?.(oldName, newName);
    },
    [sourceParameterMap, refreshSourceParameters, mappingTree, refreshMappingTree, onRenameParameter],
  );

  /** The document currently shown for a type: one of the bodies, or the parameter of that id. */
  const getDocument = useCallback(
    (documentType: DocumentType, documentId: string): IDocument | undefined => {
      switch (documentType) {
        case DocumentType.SOURCE_BODY:
          return sourceBodyDocument;
        case DocumentType.TARGET_BODY:
          return targetBodyDocument;
        case DocumentType.PARAM:
          return sourceParameterMap.get(documentId);
      }
    },
    [sourceBodyDocument, sourceParameterMap, targetBodyDocument],
  );

  const removeStaleMappings = useCallback(
    (documentType: DocumentType, documentId: string, newDocument: IDocument, documentReferenceId: string) => {
      const isFromPrimitive = getDocument(documentType, documentId) instanceof PrimitiveDocument;
      const isToPrimitive = newDocument instanceof PrimitiveDocument;
      const cleaned =
        isFromPrimitive || isToPrimitive
          ? MappingService.removeAllMappingsForDocument(mappingTree, documentType, documentReferenceId)
          : MappingService.removeStaleMappingsForDocument(mappingTree, newDocument);
      applyMappingTree(cleaned);
    },
    [applyMappingTree, getDocument, mappingTree],
  );

  const updateDocument = useCallback(
    (document: IDocument, definition: DocumentDefinition, previousDocumentReferenceId: string) => {
      DocumentService.registerSchemaNamespaces(document, latestMappingTree.current.namespaceMap);
      /** For removing stale mappings when the document structure has changed, we need to know the previous
       * documentReferenceId. This is especially important for JSON Schema where the documentId and documentReferenceId
       * can be different.
       */
      removeStaleMappings(document.documentType, document.documentId, document, previousDocumentReferenceId);
      // Shallow clone to create new reference — triggers React re-render after in-place mutations
      const cloned = Object.assign(Object.create(Object.getPrototypeOf(document)), document);
      switch (document.documentType) {
        case DocumentType.SOURCE_BODY:
          setSourceBodyDocument(cloned);
          refreshMappingTree({ structural: true });
          break;
        case DocumentType.TARGET_BODY: {
          setTargetBodyDocument(cloned);
          const sanitizedSettings = DataMapperSettingsService.sanitizeForTarget(
            dataMapperSettingsRef.current,
            document.definitionType,
          );
          applyDataMapperSettings(sanitizedSettings);
          refreshMappingTree({
            structural: true,
            targetDefinitionType: document.definitionType,
            targetDocument: cloned,
            dataMapperSettings: sanitizedSettings,
          });
          break;
        }
        case DocumentType.PARAM:
          sourceParameterMap!.set(document.documentId, cloned);
          refreshSourceParameters();
          refreshMappingTree({ structural: true });
          break;
      }
      // An unrestored entry is listed only while it is still saved: discarded, replaced by a setting
      // reapplied on the same field, or wiped by attaching a schema, it has nothing left to report.
      // A relocated one is saved at its new location now, so there is nothing left to confirm.
      setOverrideRestorations((reports) =>
        DocumentUtilService.reconcileWithSavedDefinition(
          reports,
          document.documentType,
          document.documentId,
          definition,
        ),
      );
      applyStepSettingsPatch(onUpdateDocument?.(definition));
    },
    [
      applyDataMapperSettings,
      applyStepSettingsPatch,
      onUpdateDocument,
      refreshMappingTree,
      refreshSourceParameters,
      removeStaleMappings,
      sourceParameterMap,
    ],
  );

  const sendAlert = useCallback((option: SendAlertProps) => {
    setAlerts((prev) => [...prev, option]);
  }, []);

  const closeAlert = useCallback((option: SendAlertProps) => {
    setAlerts((prev) => prev.filter((a) => a !== option));
  }, []);

  /**
   * Hides one part of a report for this session: the unrestored entries stay saved, so they are
   * raised again on the next open, and relocated ones are saved at their new location with the
   * next change to the document.
   */
  const closeOverrideRestoration = useCallback((report: IOverrideRestorationReport, part: 'failures' | 'relocated') => {
    setOverrideRestorations((reports) =>
      reports.flatMap((r) => {
        if (r !== report) return [r];
        const rest = { ...r, [part]: [] };
        return rest.failures.length > 0 || rest.relocated.length > 0 ? [rest] : [];
      }),
    );
  }, []);

  /**
   * Saves a document's definition as it stands, and brings its report in line with it. For Discard
   * and Keep, which change no structure: the discarded entries were never applied, and a relocated
   * one is already where it now lives. Going through `updateDocument` would run its stale-mapping
   * pass, which drops the mappings under an override that failed to restore. Those still serve
   * once the user reapplies the override on the current field.
   */
  const saveDefinition = useCallback(
    (document: IDocument) => {
      const { documentType, documentId, definition } = document;
      setOverrideRestorations((reports) =>
        DocumentUtilService.reconcileWithSavedDefinition(reports, documentType, documentId, definition),
      );
      applyStepSettingsPatch(onUpdateDocument?.(definition));
    },
    [applyStepSettingsPatch, onUpdateDocument],
  );

  const discardUnrestoredOverrides = useCallback(
    (report: IOverrideRestorationReport) => {
      const document = getDocument(report.documentType, report.documentId);
      if (!document) {
        closeOverrideRestoration(report, 'failures');
        return;
      }
      DocumentUtilService.discardUnrestoredOverrides(document, report.failures);
      saveDefinition(document);
    },
    [closeOverrideRestoration, getDocument, saveDefinition],
  );

  const keepRelocatedOverrides = useCallback(
    (report: IOverrideRestorationReport) => {
      const document = getDocument(report.documentType, report.documentId);
      if (!document) {
        closeOverrideRestoration(report, 'relocated');
        return;
      }
      saveDefinition(document);
    },
    [closeOverrideRestoration, getDocument, saveDefinition],
  );

  // Show all variables regardless of scope depth — they are defined via target-side context menu
  // (scope-restricted DnD validation is tracked in a separate issue)
  const variables = useMemo(() => MappingService.getAllVariables(mappingTree), [mappingTree]);

  const targetRenderIndex = useMemo(
    () => TargetRenderService.buildIndex(structuralMappingTree, { sourceParameterMap, sourceBody: sourceBodyDocument }),
    [structuralMappingTree, sourceParameterMap, sourceBodyDocument],
  );

  const value = useMemo(() => {
    return {
      isLoading,
      setIsLoading,
      activeView,
      setActiveView,
      sourceParameterMap,
      isSourceParametersExpanded,
      setSourceParametersExpanded,
      refreshSourceParameters,
      deleteSourceParameter,
      renameSourceParameter,
      sourceBodyDocument,
      targetBodyDocument,
      updateDocument,
      mappingTree,
      structuralMappingTree,
      targetRenderIndex,
      refreshMappingTree,
      resetMappingTree,
      variables,
      alerts,
      sendAlert,
      debug,
      setDebug,
      dataMapperSettings,
      updateDataMapperSettings,
    };
  }, [
    isLoading,
    activeView,
    sourceParameterMap,
    isSourceParametersExpanded,
    refreshSourceParameters,
    deleteSourceParameter,
    renameSourceParameter,
    sourceBodyDocument,
    targetBodyDocument,
    updateDocument,
    mappingTree,
    structuralMappingTree,
    targetRenderIndex,
    refreshMappingTree,
    resetMappingTree,
    variables,
    alerts,
    sendAlert,
    debug,
    dataMapperSettings,
    updateDataMapperSettings,
  ]);

  return (
    <DataMapperContext.Provider value={value}>
      {isLoading ? (
        <Loading small />
      ) : (
        <>
          <AlertGroup isToast className="datamapper-alert-group">
            {overrideRestorations.flatMap((report) => {
              const key = `${report.documentType}|${report.documentId}`;
              return [
                report.failures.length > 0 && (
                  <UnrestoredOverridesAlert
                    key={`unrestored|${key}`}
                    report={report}
                    onDiscard={() => {
                      discardUnrestoredOverrides(report);
                    }}
                    onClose={() => {
                      closeOverrideRestoration(report, 'failures');
                    }}
                  />
                ),
                report.relocated.length > 0 && (
                  <RelocatedOverridesAlert
                    key={`relocated|${key}`}
                    report={report}
                    onKeep={() => {
                      keepRelocatedOverrides(report);
                    }}
                    onClose={() => {
                      closeOverrideRestoration(report, 'relocated');
                    }}
                  />
                ),
              ];
            })}
            {alerts.map((option, index) => (
              <Alert
                key={option.key ?? `alert-key-${index}`}
                variant={option.variant}
                title={option.title}
                timeout
                onTimeout={() => {
                  closeAlert(option);
                }}
                actionClose={
                  <AlertActionCloseButton
                    onClose={() => {
                      closeAlert(option);
                    }}
                  />
                }
              >
                {option.description && <>{option.description}</>}
              </Alert>
            ))}
          </AlertGroup>
          {children}
        </>
      )}
    </DataMapperContext.Provider>
  );
};
