import { Alert, AlertActionCloseButton, AlertActionLink, List, ListItem } from '@patternfly/react-core';
import { FunctionComponent } from 'react';

import { DocumentType } from '../../models/datamapper/document';
import {
  IOverrideRestorationReport,
  OverrideKind,
  OverrideRestorationFailureReason,
} from '../../models/datamapper/metadata';

/** Named after the field menu action that creates each kind, so the user knows where to reapply it. */
const KIND_LABELS: Record<OverrideKind, string> = {
  typeOverride: 'Override Field',
  choiceSelection: 'Select Member',
  substitution: 'Select Substitute',
};

/**
 * Kept as a table so that a new {@link OverrideRestorationFailureReason} cannot be added without its
 * wording: a missing case would mean an override is dropped and nothing is said about it, which is
 * the exact failure this alert exists to end.
 */
const REASONS: Record<OverrideRestorationFailureReason, string> = {
  unresolved: 'the schema no longer contains this field',
  ambiguous: 'the schema changed and more than one field now matches, so it was not applied to a guess',
  searchExhausted: 'the search for this field grew too large to finish on this schema',
  missingMember: 'the choice no longer has the selected member',
  unreadableType: 'the saved type cannot be resolved against this schema',
  unknownSubstitute: 'the saved substitute is no longer among the available elements',
  conflict: 'the schema changed and another saved setting now resolves to the same field',
};

/** Names a document the way the user finds it on the canvas: by side, and a parameter by its name. */
const getDocumentLabel = (documentType: DocumentType, documentId: string): string => {
  switch (documentType) {
    case DocumentType.SOURCE_BODY:
      return 'Source body';
    case DocumentType.TARGET_BODY:
      return 'Target body';
    case DocumentType.PARAM:
      return `Parameter "${documentId}"`;
  }
};

type UnrestoredOverridesAlertProps = {
  report: IOverrideRestorationReport;
  /** Removes the listed settings from the document, so they are no longer saved. */
  onDiscard: () => void;
  /** Hides the alert and keeps the settings. */
  onClose: () => void;
};

/**
 * Lists the persisted overrides of one document that could not be put back, with a way to discard
 * them. It does not expire: it names configuration the user has to act on, which an alert that
 * clears itself a few seconds after the editor opens would not deliver.
 *
 * Every entry is listed. The title stays short and the list is in the expandable part, so a schema
 * edit that breaks many paths at once still names each of them.
 */
export const UnrestoredOverridesAlert: FunctionComponent<UnrestoredOverridesAlertProps> = ({
  report,
  onDiscard,
  onClose,
}) => {
  const isSingle = report.failures.length === 1;
  const title =
    `${report.failures.length} saved ${isSingle ? 'setting' : 'settings'} could not be restored in ` +
    getDocumentLabel(report.documentType, report.documentId);

  return (
    <Alert
      variant="warning"
      title={title}
      timeout={false}
      isExpandable
      data-testid={`unrestored-overrides-alert-${report.documentType}-${report.documentId}`}
      actionClose={<AlertActionCloseButton onClose={onClose} />}
      actionLinks={
        <AlertActionLink onClick={onDiscard}>
          {isSingle ? 'Discard this setting' : 'Discard these settings'}
        </AlertActionLink>
      }
    >
      <p>
        {isSingle ? 'It stays saved and is restored' : 'They stay saved and are restored'} once the schema matches
        again. Discard {isSingle ? 'it' : 'them'} if no longer needed, then reapply what you still want on the current
        fields.
      </p>
      <List>
        {report.failures.map((failure, index) => (
          <ListItem key={`${failure.kind}|${failure.override.schemaPath}|${index}`}>
            {KIND_LABELS[failure.kind]} on &quot;{failure.override.schemaPath}&quot;: {REASONS[failure.reason]}
          </ListItem>
        ))}
      </List>
    </Alert>
  );
};

type RelocatedOverridesAlertProps = {
  report: IOverrideRestorationReport;
  /** Saves the document, which records the new locations. */
  onKeep: () => void;
  /** Hides the alert. The new locations are still saved with the next change to the document. */
  onClose: () => void;
};

/**
 * Lists the persisted overrides of one document that were restored on a field their saved path no
 * longer names. Each was the only field that matched once the schema changed around it, so it is
 * applied, but on a field the user has not confirmed: a setting that moved without a word would
 * read as the user's own choice. It does not expire, for the same reason the unrestored alert does
 * not.
 */
export const RelocatedOverridesAlert: FunctionComponent<RelocatedOverridesAlertProps> = ({
  report,
  onKeep,
  onClose,
}) => {
  const isSingle = report.relocated.length === 1;
  const title =
    `${report.relocated.length} saved ${isSingle ? 'setting was' : 'settings were'} restored at a new location in ` +
    getDocumentLabel(report.documentType, report.documentId);

  return (
    <Alert
      variant="info"
      title={title}
      timeout={false}
      isExpandable
      data-testid={`relocated-overrides-alert-${report.documentType}-${report.documentId}`}
      actionClose={<AlertActionCloseButton onClose={onClose} />}
      actionLinks={
        <AlertActionLink onClick={onKeep}>
          {isSingle ? 'Keep the new location' : 'Keep the new locations'}
        </AlertActionLink>
      }
    >
      <p>
        The schema changed around {isSingle ? 'it' : 'them'}. Check that {isSingle ? 'it is' : 'they are'} on the
        intended {isSingle ? 'field' : 'fields'}: the new {isSingle ? 'location is' : 'locations are'} saved with your
        next change to this document.
      </p>
      <List>
        {report.relocated.map((relocated, index) => (
          <ListItem key={`${relocated.kind}|${relocated.from}|${index}`}>
            {KIND_LABELS[relocated.kind]} moved from &quot;{relocated.from}&quot; to &quot;
            {relocated.override.schemaPath}&quot;
          </ListItem>
        ))}
      </List>
    </Alert>
  );
};
