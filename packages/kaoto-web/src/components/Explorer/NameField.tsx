import { TextInput } from '@carbon/react';
import {
  FunctionComponent,
  KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

/** The path the name leads to, why it cannot be used, or that it is the name the field started with */
export type NameResult = { path: string } | { error: string } | 'unchanged';

interface NameFieldProps {
  /** The id of the input */
  id: string;
  /** The accessible name of the input, e.g. "Rename file" */
  label: string;
  initialName: string;
  /**
   * The text in the field, `undefined` while it shows `initialName`. Kept by the caller, so that a field mounted again,
   * e.g. after it was scrolled out of view and back, shows what was typed.
   */
  text: string | undefined;
  onTextChange: (text: string) => void;
  'data-testid'?: string;
  validate: (name: string) => NameResult;
  /** Stores the path; when it rejects, the field shows the error and stays open */
  commit: (path: string) => Promise<void>;
  /**
   * Called once naming is over, after the path was stored or naming was cancelled.
   *
   * @param byKeyboard whether Enter or Escape ended it, so that focus goes back to the tree; when the field lost the
   * focus, it stays where the user put it
   */
  onDone: (byKeyboard: boolean) => void;
}

/**
 * Names a file or folder in place in the Explorer.
 *
 * Enter and clicking elsewhere store the name, Escape cancels. Clicking elsewhere with a name that cannot be used
 * cancels as well, while Enter keeps the field open with the error. The part of the name before its first dot is
 * selected, so that typing replaces the name and keeps the extension. The error shows once the name was changed or
 * Enter was pressed, so that an empty field does not open with an error.
 */
export const NameField: FunctionComponent<NameFieldProps> = ({
  id,
  label,
  initialName,
  text,
  onTextChange,
  'data-testid': dataTestId,
  validate,
  commit,
  onDone,
}) => {
  /** The name the field opened with; a renamed entry's name changes once it is stored, shortly before it closes */
  const [openedName] = useState(initialName);
  const name = text ?? openedName;
  /** Whether the field mounted with typed text, as after scrolling back to it: the caret then goes after the text */
  const [mountedWithTypedText] = useState(name !== openedName);
  const [failure, setFailure] = useState<string>();
  const [attempted, setAttempted] = useState(false);
  const [committing, setCommitting] = useState(false);
  /**
   * Set once the field is finished, stored or cancelled, or once it unmounted. Anything that comes in late is ignored
   * then, e.g. the blur of a field about to unmount. A store that finishes is the one exception, see submit.
   */
  const closed = useRef(false);
  useEffect(() => {
    // StrictMode runs the effect, its cleanup and the effect again, so the flag is reset on every run
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  /**
   * Focuses the input once it is attached and selects the part of the opened name before its first dot, or puts the
   * caret after the text typed before the field mounted again
   */
  const focusInput = useCallback(
    (input: HTMLInputElement | null) => {
      if (!input) return;
      input.focus();
      if (mountedWithTypedText) {
        input.setSelectionRange(input.value.length, input.value.length);
        return;
      }
      const dot = openedName.indexOf('.');
      input.setSelectionRange(0, dot > 0 ? dot : openedName.length);
    },
    [openedName, mountedWithTypedText],
  );

  const result = validate(name);
  const unchanged = result === 'unchanged';
  let error = failure;
  if (typeof result === 'object' && 'error' in result) error = result.error;
  const showError = !!error && !unchanged && (name !== openedName || attempted);

  const finish = (byKeyboard: boolean) => {
    if (closed.current) return;
    closed.current = true;
    onDone(byKeyboard);
  };

  const submit = async (byKeyboard: boolean) => {
    if (closed.current || committing) return;
    if (unchanged) {
      finish(byKeyboard);
      return;
    }
    if ('error' in result) {
      // Enter keeps the field open with the error; leaving the field gives up
      if (byKeyboard) setAttempted(true);
      else finish(false);
      return;
    }

    setCommitting(true);
    try {
      await commit(result.path);
      // Reported even when the field has unmounted by now, e.g. as the stored entry sorts out of the rendered rows:
      // the Explorer still closes the field, and ignores the report when another field has taken its place
      closed.current = true;
      onDone(byKeyboard);
    } catch (commitError) {
      setFailure(commitError instanceof Error ? commitError.message : String(commitError));
      setAttempted(true);
      setCommitting(false);
    }
  };

  /** Enter stores, Escape cancels; both are left to an IME composition, which they confirm or cancel */
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void submit(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      // A started store cannot be taken back, so the field stays until it is done
      if (!committing) finish(true);
    }
  };

  return (
    // The tree item around the field would take its clicks and keys: select the file, toggle, or search the tree
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <span
      className="cs--explorer__rename"
      onClick={(event) => {
        event.stopPropagation();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
      }}
    >
      <TextInput
        id={id}
        ref={focusInput}
        size="sm"
        labelText={label}
        hideLabel
        value={name}
        readOnly={committing}
        invalid={showError}
        invalidText={error}
        autoComplete="off"
        data-testid={dataTestId}
        onChange={(event) => {
          onTextChange(event.target.value);
          setFailure(undefined);
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => {
          void submit(false);
        }}
      />
    </span>
  );
};
