import { ButtonVariant } from '@patternfly/react-core';
import { cloneDeep } from 'lodash';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { EntityType } from '../models/entities';
import { IClipboardContent } from '../models/visualization/clipboard';
import { ACTION_ID_CONFIRM, ActionConfirmationModalContext } from '../providers/action-confirmation-modal.provider';
import { EntitiesContext } from '../providers/entities.provider';
import { VisibleFlowsContext } from '../providers/visible-flows.provider';
import { ClipboardService } from '../services/visualization/clipboard.service';
import { updateIds } from '../utils/update-ids';

/**
 * Hook to handle pasting entities from clipboard at the canvas level
 */
export const usePasteEntity = () => {
  const entitiesContext = useContext(EntitiesContext);
  const visibleFlowsContext = useContext(VisibleFlowsContext)!;
  const actionConfirmationContext = useContext(ActionConfirmationModalContext);
  const [isCompatible, setIsCompatible] = useState(false);
  const clipboardCacheRef = useRef<IClipboardContent | null | undefined>(undefined);

  /**
   * Infer clipboard compatibility from the YAML key name matched against the active canvas
   */
  const inferClipboardCompatibility = useCallback(
    (pastedContent: IClipboardContent | null): boolean => {
      if (!pastedContent || !entitiesContext) return false;

      const { name } = pastedContent;
      const camelResource = entitiesContext.camelResource;

      // Check if name matches a supported entity type (e.g. "route" on a Route canvas)
      if (camelResource.supportedEntities.some((entity) => name === entity.type)) {
        return true;
      }

      // Check if name matches the resource's own type (e.g. Kamelet, Pipe, Test)
      // Use case-insensitive comparison since clipboard uses lowercase (pipe, kamelet)
      // while resource types use capitalized names (Pipe, Kamelet)
      if (name.toLowerCase() === camelResource.getType().toLowerCase()) {
        return true;
      }

      return false;
    },
    [entitiesContext],
  );

  /** Compatibility check on effect — caches the result so onPasteEntity reuses it */
  useEffect(() => {
    let cancelled = false;
    clipboardCacheRef.current = undefined;
    const validate = async () => {
      try {
        await navigator.permissions.query({ name: 'clipboard-read' as PermissionName });
        const pastedNodeValue = await ClipboardService.paste();
        if (!cancelled) {
          clipboardCacheRef.current = pastedNodeValue;
          setIsCompatible(inferClipboardCompatibility(pastedNodeValue));
        }
      } catch (error) {
        /**
         * The clipboard could not be read ahead of the click, which is the normal case outside
         * Chromium: `clipboard-read` is not a permission name Firefox or Safari recognise, so the
         * query throws, and a read this early would be refused for lack of user activation anyway.
         * Leave the cache `undefined` — "not known yet" rather than "nothing to paste" — so the
         * read onPasteEntity already falls back to happens inside the click, where the gesture is.
         */
        console.warn('Could not read the clipboard before the click, deferring it to the paste:', error);
        if (!cancelled) {
          clipboardCacheRef.current = undefined;
          setIsCompatible(true);
        }
      }
    };

    void validate();
    return () => {
      cancelled = true;
    };
  }, [inferClipboardCompatibility]);

  /**
   * Paste entity from clipboard — reuses the cached result from the compatibility check
   * to avoid a second clipboard read (TOCTOU).
   */
  const onPasteEntity = useCallback(async () => {
    if (!entitiesContext) return;
    // If the effect hasn't resolved yet, do a fresh read rather than failing immediately
    const clipboardContent =
      clipboardCacheRef.current !== undefined ? clipboardCacheRef.current : await ClipboardService.paste();

    if (!clipboardContent) {
      await actionConfirmationContext?.actionConfirmation({
        title: 'Invalid Paste Action',
        text: 'No valid content found in clipboard.',
        buttonOptions: {},
      });
      return;
    }

    // Validate compatibility
    const compatible = inferClipboardCompatibility(clipboardContent);
    if (!compatible) {
      await actionConfirmationContext?.actionConfirmation({
        title: 'Invalid Paste Action',
        text: 'Pasted entity is not compatible with the current resource type.',
        buttonOptions: {},
      });
      return;
    }

    const camelResource = entitiesContext.camelResource;
    const supportsMultiple = camelResource.supportsMultipleVisualEntities();

    // For single-entity resources (Kamelet, Pipe), ask if user wants to replace
    if (!supportsMultiple) {
      const existingEntities = camelResource.getVisualEntities();
      if (existingEntities.length > 0) {
        const result = await actionConfirmationContext?.actionConfirmation({
          title: 'Replace Existing Entity?',
          text: 'This resource type supports only one entity. Do you want to replace the existing entity?',
          buttonOptions: {
            [ACTION_ID_CONFIRM]: {
              buttonText: 'Replace',
              variant: ButtonVariant.primary,
            },
          },
        });

        if (result !== ACTION_ID_CONFIRM) {
          return;
        }

        // Remove existing entities
        const existingIds = existingEntities.map((entity) => entity.id);
        camelResource.removeEntity(existingIds);
      }
    }

    // Clone and update IDs to prevent duplication
    const updatedContent = updateIds(cloneDeep(clipboardContent));

    const entityTemplate = supportsMultiple
      ? { [updatedContent.name]: updatedContent.definition }
      : updatedContent.definition;

    const newId = camelResource.addNewEntity(updatedContent.name as EntityType, entityTemplate);

    // Make the new entity visible
    if (newId) {
      visibleFlowsContext.visualFlowsApi.showFlows([newId]);
    }

    // Update entities in context
    entitiesContext.updateEntitiesFromCamelResource();
  }, [actionConfirmationContext, inferClipboardCompatibility, entitiesContext, visibleFlowsContext.visualFlowsApi]);

  return useMemo(
    () => ({
      isCompatible,
      onPasteEntity,
    }),
    [isCompatible, onPasteEntity],
  );
};
