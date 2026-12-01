import './FieldWrapper.scss';

import { Idea, Information, WarningFilled } from '@carbon/icons-react';
import { IconButton, Stack, Tag, Toggletip, ToggletipButton, ToggletipContent } from '@carbon/react';
import clsx from 'clsx';
import { FunctionComponent, PropsWithChildren, ReactNode, Ref } from 'react';

import { FieldProps } from '../models/typings';
import { capitalizeString } from '../utils/capitalize-string';

interface FieldWrapperProps extends FieldProps {
  type?: string;
  title?: ReactNode;
  description?: string;
  defaultValue?: string;
  errors?: string[];
  isRow?: boolean;
  isRaw?: boolean;
  /** Hides the info toggletip, useful when there is no label, description or default to show */
  hideInfo?: boolean;
  onOpenSuggestions?: () => void;
  /** Goes on the suggestions button, so that the suggestions see a click on it as theirs */
  suggestionsTriggerRef?: Ref<HTMLButtonElement>;
}

export const FieldWrapper: FunctionComponent<PropsWithChildren<FieldWrapperProps>> = ({
  propName,
  required,
  title,
  type,
  description,
  defaultValue = 'no default value',
  errors,
  isRow = false,
  children,
  isRaw = false,
  hideInfo = false,
  onOpenSuggestions,
  suggestionsTriggerRef,
}) => {
  const id = `${propName}-popover`;
  const rawLabel = title ?? propName.split('.').pop();
  const label = typeof rawLabel === 'string' ? capitalizeString(rawLabel) : rawLabel;
  const labelText = typeof label === 'string' ? label : capitalizeString(propName.split('.').pop() ?? propName);

  return (
    <Stack gap={3} className={clsx({ 'kaoto-form__wrapper--row': isRow })} data-testid={`${propName}__field-wrapper`}>
      <div className="kaoto-field-wrapper__label-container">
        <label className="kaoto-field-wrapper__label">
          {required && <span className="kaoto-field-wrapper__required">*</span>}
          {label}
        </label>
        {isRaw && <Tag size="sm">raw</Tag>}
        {!hideInfo && (
          <Toggletip autoAlign>
            <ToggletipButton label={`More info for ${labelText} field`}>
              <Information />
            </ToggletipButton>
            <ToggletipContent className="kaoto-field-wrapper__toggletip-content">
              <p>
                <strong>
                  {label} {type && `<${type}>`}
                </strong>
              </p>
              <p>{description}</p>
              {defaultValue && <p>Default: {defaultValue}</p>}
            </ToggletipContent>
          </Toggletip>
        )}
        {onOpenSuggestions && (
          <IconButton
            autoAlign
            kind="ghost"
            size="sm"
            label="Open suggestions (Ctrl+Space)"
            ref={suggestionsTriggerRef}
            onClick={onOpenSuggestions}
            data-testid={`${propName}__open-suggestions-button`}
          >
            <Idea />
          </IconButton>
        )}
      </div>

      {children}

      {errors && (
        <div className="kaoto-field-wrapper__error-container">
          <WarningFilled size={16} className="kaoto-field-wrapper__error-icon" />
          <div>
            {errors.map((error) => (
              <div key={error} id={id} aria-live="polite" aria-atomic="true">
                {error}
              </div>
            ))}
          </div>
        </div>
      )}
    </Stack>
  );
};
