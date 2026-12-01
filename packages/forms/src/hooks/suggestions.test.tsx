import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { forwardRef, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import type { Mock } from 'vitest';

import { SuggestionProvider } from '../models/suggestions';
import { SuggestionContext } from '../providers';
import { useSuggestions } from './suggestions';

// These tests exercise the hook's menu behavior. Carbon's MenuItem uses
// floating-ui positioning, which is expensive in jsdom for every suggestion.
vi.mock('@carbon/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@carbon/react')>();
  const MenuItem = forwardRef<HTMLLIElement, React.ComponentProps<typeof actual.MenuItem>>(
    ({ label, children, disabled, onClick, onKeyDown }, ref) => (
      <li ref={ref} role="menuitem" aria-label={label} aria-disabled={disabled} onClick={onClick} onKeyDown={onKeyDown}>
        {label}
        {children && <ul role="menu">{children}</ul>}
      </li>
    ),
  );
  MenuItem.displayName = 'MenuItem';

  // As Carbon's, the open menu is a portal into the body and forwards its ref to its list
  const { createPortal } = await import('react-dom');
  const Menu = forwardRef<HTMLUListElement, React.ComponentProps<typeof actual.Menu>>(
    ({ children, label, open }, ref) =>
      open
        ? createPortal(
            <ul ref={ref} role="menu" aria-label={label}>
              {children}
            </ul>,
            document.body,
          )
        : null,
  );
  Menu.displayName = 'Menu';

  return { ...actual, Menu, MenuItem };
});

const StatefulSuggestionProvider = ({ children, getProviders }: { children: ReactNode; getProviders: Mock }) => {
  const [currentOpenMenu, setCurrentOpenMenu] = useState<string | null>(null);
  const contextValue = useMemo(
    () => ({ getProviders, currentOpenMenu, setCurrentOpenMenu }),
    [getProviders, currentOpenMenu],
  );
  return <SuggestionContext.Provider value={contextValue}>{children}</SuggestionContext.Provider>;
};

describe('useSuggestions', () => {
  let setValueMock: Mock;
  let mockProvider: SuggestionProvider;
  let getProvidersMock: Mock;

  const TestComponent = ({ disabled = false, readOnly = false }: { disabled?: boolean; readOnly?: boolean }) => {
    const inputRef = useRef<HTMLInputElement>(null);
    const [value, setValue] = useState<string | number>('');

    const { suggestionsMenu, openSuggestions, suggestionsTriggerRef } = useSuggestions({
      propName: 'testProp',
      schema: { type: 'string' },
      value,
      setValue: (value) => {
        setValue(value);
        setValueMock(value);
      },
      inputRef,
    });

    useEffect(() => {
      inputRef.current?.focus();
    }, []);

    return (
      <>
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
          }}
          data-testid="test-input"
          aria-label="Test input"
          disabled={disabled}
          readOnly={readOnly}
        />

        {suggestionsMenu}

        <p>Outside the field</p>
        <button type="button">Secondary focus</button>
        <button type="button" ref={suggestionsTriggerRef} onClick={openSuggestions}>
          Open suggestions
        </button>
      </>
    );
  };

  const renderWithContext = (children: ReactNode) => {
    return render(<StatefulSuggestionProvider getProviders={getProvidersMock}>{children}</StatefulSuggestionProvider>);
  };

  beforeEach(() => {
    setValueMock = vi.fn();
    getProvidersMock = vi.fn();

    mockProvider = {
      id: 'test-provider',
      appliesTo: vi.fn().mockReturnValue(true),
      getSuggestions: vi.fn().mockResolvedValue([
        { value: 'suggestion1', description: 'First suggestion' },
        { value: 'suggestion2', description: 'Second suggestion', group: 'group1' },
      ]),
    };

    getProvidersMock.mockReturnValue([mockProvider]);
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  it('should not render anything if not visible', async () => {
    const inputElement = document.createElement('input');
    const inputRef = { current: inputElement };

    const { result } = renderHook(
      () =>
        useSuggestions({
          inputRef,
          propName: 'testProp',
          schema: { type: 'string' },
          value: '',
          setValue: setValueMock,
        }),
      {
        wrapper: ({ children }) => (
          <SuggestionContext.Provider
            value={{ getProviders: getProvidersMock, currentOpenMenu: null, setCurrentOpenMenu: vi.fn() }}
          >
            {children}
          </SuggestionContext.Provider>
        ),
      },
    );

    await waitFor(() => {
      expect(mockProvider.getSuggestions).not.toHaveBeenCalled();
    });

    expect(result.current.suggestionsMenu).toBeNull();
  });

  it('should handle setValue being undefined', () => {
    const propsWithoutSetValue: Parameters<typeof useSuggestions>[0] = {
      propName: 'testProp',
      schema: { type: 'string' },
      value: '',
      inputRef: { current: document.createElement('input') },
    };

    const { result } = renderHook(() => useSuggestions(propsWithoutSetValue), {
      wrapper: ({ children }) => (
        <SuggestionContext.Provider
          value={{ getProviders: getProvidersMock, currentOpenMenu: null, setCurrentOpenMenu: vi.fn() }}
        >
          {children}
        </SuggestionContext.Provider>
      ),
    });

    expect(result.current).toBeDefined();
  });

  it('should not register event listeners if there is no inputRef', async () => {
    const addEventListenerSpy = vi.spyOn(HTMLInputElement.prototype, 'addEventListener');
    const inputRef = { current: null };

    await act(async () => {
      renderHook(
        () =>
          useSuggestions({
            inputRef,
            propName: 'testProp',
            schema: { type: 'string' },
            value: '',
            setValue: setValueMock,
          }),
        {
          wrapper: ({ children }) => (
            <SuggestionContext.Provider
              value={{ getProviders: getProvidersMock, currentOpenMenu: null, setCurrentOpenMenu: vi.fn() }}
            >
              {children}
            </SuggestionContext.Provider>
          ),
        },
      );
    });

    expect(addEventListenerSpy).not.toHaveBeenCalled();
  });

  it('should register event listeners immediately when input is already focused', async () => {
    const addEventListenerSpy = vi.spyOn(HTMLInputElement.prototype, 'addEventListener');

    // Create an input element and focus it before creating the hook
    const inputElement = document.createElement('input');
    document.body.appendChild(inputElement);
    inputElement.focus();

    // Verify the input is focused
    expect(document.activeElement).toBe(inputElement);

    const inputRef = { current: inputElement };

    await act(async () => {
      renderHook(
        () =>
          useSuggestions({
            inputRef,
            propName: 'testProp',
            schema: { type: 'string' },
            value: '',
            setValue: setValueMock,
          }),
        {
          wrapper: ({ children }) => (
            <SuggestionContext.Provider
              value={{ getProviders: getProvidersMock, currentOpenMenu: null, setCurrentOpenMenu: vi.fn() }}
            >
              {children}
            </SuggestionContext.Provider>
          ),
        },
      );
    });

    // Verify that addEventListener was called immediately because input was already focused
    expect(addEventListenerSpy).toHaveBeenCalledWith('keydown', expect.any(Function));

    // Clean up
    document.body.removeChild(inputElement);
    addEventListenerSpy.mockRestore();
  });

  it('should cleanup event listeners when input ref changes', () => {
    const addEventListenerSpy = vi.spyOn(HTMLInputElement.prototype, 'addEventListener');
    const removeEventListenerSpy = vi.spyOn(HTMLInputElement.prototype, 'removeEventListener');

    const props: Parameters<typeof useSuggestions>[0] = {
      propName: 'testProp',
      schema: { type: 'string' },
      value: '',
      setValue: setValueMock,
      inputRef: { current: document.createElement('input') },
    };

    const { rerender } = renderHook(() => useSuggestions(props), {
      wrapper: ({ children }) => (
        <SuggestionContext.Provider
          value={{ getProviders: getProvidersMock, currentOpenMenu: null, setCurrentOpenMenu: vi.fn() }}
        >
          {children}
        </SuggestionContext.Provider>
      ),
    });

    expect(addEventListenerSpy).toHaveBeenCalled();

    // Change input ref
    props.inputRef = { current: document.createElement('input') };
    rerender();

    expect(removeEventListenerSpy).toHaveBeenCalled();

    addEventListenerSpy.mockRestore();
    removeEventListenerSpy.mockRestore();
  });

  it('should handle keyboard events only when input is focused', async () => {
    const result = renderWithContext(<TestComponent />);

    expect(result.queryByText('suggestion1')).not.toBeInTheDocument();

    await act(async () => {
      const button = result.getByRole('button', { name: 'Secondary focus' });
      fireEvent.focus(button);
      fireEvent.keyDown(button, { ctrlKey: true, code: 'Space' });
    });

    await waitFor(() => {
      expect(result.queryByText('suggestion1')).not.toBeInTheDocument();
    });
  });

  it('should show suggestions menu when pressing Ctrl+Space', async () => {
    const result = renderWithContext(<TestComponent />);

    expect(result.queryByTestId('suggestion-menu')).not.toBeInTheDocument();

    await act(async () => {
      fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
    });

    await waitFor(() => {
      expect(result.getByTestId('suggestions-menu')).toBeInTheDocument();
    });
  });

  describe('Escape key handling', () => {
    it('should hide suggestions menu when Escape is pressed', async () => {
      const result = renderWithContext(<TestComponent />);

      await act(async () => {
        fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
      });

      await waitFor(() => {
        expect(result.getByTestId('suggestions-menu')).toBeInTheDocument();
      });

      await act(async () => {
        fireEvent.focus(result.getByTestId('test-input'));
        fireEvent.keyDown(result.getByTestId('test-input'), { key: 'Escape' });
      });

      await waitFor(() => {
        expect(result.queryByTestId('suggestions-menu')).not.toBeInTheDocument();
      });
    });

    it('should hide suggestions menu when Escape is pressed in the search field', async () => {
      const result = renderWithContext(<TestComponent />);

      await act(async () => {
        fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
      });

      await waitFor(() => {
        expect(result.getByTestId('suggestions-menu')).toBeInTheDocument();
      });

      await act(async () => {
        const searchInput = result.getByRole('searchbox');
        expect(searchInput).toBeInTheDocument();

        fireEvent.focus(searchInput!);
        fireEvent.keyDown(searchInput!, { key: 'Escape' });
      });

      await waitFor(() => {
        expect(result.queryByTestId('suggestions-menu')).not.toBeInTheDocument();
      });
    });

    it('should return the focus to the input when pressing Escape', async () => {
      const result = renderWithContext(<TestComponent />);

      const input = result.getByRole('textbox');
      const focusSpy = vi.spyOn(input, 'focus');

      // Open suggestions menu
      await act(async () => {
        fireEvent.focus(input);
        fireEvent.keyDown(input, { ctrlKey: true, code: 'Space' });
      });

      // Press Escape to close suggestions
      await act(async () => {
        const suggestionItem = result.getByText('suggestion1');
        fireEvent.keyDown(suggestionItem, { key: 'Escape' });
      });

      await waitFor(() => {
        expect(focusSpy).toHaveBeenCalled();
      });
    });
  });

  it('should fetch suggestions from providers when value changes', async () => {
    const result = renderWithContext(<TestComponent />);

    await act(async () => {
      fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
    });

    await waitFor(() => {
      expect(mockProvider.getSuggestions).toHaveBeenCalledTimes(1);
      expect(mockProvider.getSuggestions).toHaveBeenCalledWith('', {
        cursorPosition: 0,
        inputValue: '',
        propertyName: 'testProp',
      });
    });

    await act(async () => {
      fireEvent.change(result.getByTestId('test-input'), { target: { value: 'new value' } });
    });

    await waitFor(() => {
      expect(mockProvider.getSuggestions).toHaveBeenCalledTimes(2);
      expect(mockProvider.getSuggestions).toHaveBeenCalledWith('value', {
        cursorPosition: 9,
        inputValue: 'new value',
        propertyName: 'testProp',
      });
    });
  });

  it('should select an option and return to the input when clicking on it', async () => {
    const result = renderWithContext(<TestComponent />);

    const input = result.getByRole('textbox') as HTMLInputElement;
    const focusSpy = vi.spyOn(input, 'focus');
    const selectionRangeSpy = vi.spyOn(input, 'setSelectionRange');

    // Open suggestions menu
    await act(async () => {
      fireEvent.focus(input);
      fireEvent.keyDown(input, { ctrlKey: true, code: 'Space' });
    });

    await act(async () => {
      const suggestionItem = result.getByText('suggestion1');
      fireEvent.click(suggestionItem);
    });

    expect(focusSpy).toHaveBeenCalled();
    expect(selectionRangeSpy).toHaveBeenCalled();
  });

  it('should select an option when pressing Enter', async () => {
    const result = renderWithContext(<TestComponent />);

    const input = result.getByRole('textbox') as HTMLInputElement;
    const focusSpy = vi.spyOn(input, 'focus');
    const selectionRangeSpy = vi.spyOn(input, 'setSelectionRange');

    // Open suggestions menu
    await act(async () => {
      fireEvent.focus(input);
      fireEvent.keyDown(input, { ctrlKey: true, code: 'Space' });
    });

    await act(async () => {
      const suggestionItem = result.getByText('suggestion1');
      fireEvent.keyDown(suggestionItem, { key: 'Enter' });
    });

    expect(focusSpy).toHaveBeenCalled();
    expect(selectionRangeSpy).toHaveBeenCalled();
  });

  it('should group suggestions correctly', async () => {
    mockProvider.getSuggestions = vi.fn().mockResolvedValue([
      { value: 'root1', description: 'Root suggestion' },
      { value: 'grouped1', description: 'Grouped suggestion', group: 'TestGroup' },
      { value: 'grouped2', description: 'Another grouped suggestion', group: 'TestGroup' },
    ]);

    const result = renderWithContext(<TestComponent />);

    await act(async () => {
      fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
    });

    await waitFor(() => {
      expect(result.getByText('root1')).toBeInTheDocument();
      expect(result.getByText('TestGroup')).toBeInTheDocument();
    });
  });

  describe('when no suggestions are available', () => {
    it('should show "No suggestions available" when no suggestions are provided', async () => {
      mockProvider.getSuggestions = vi.fn().mockResolvedValue([]);

      const result = renderWithContext(<TestComponent />);
      await act(async () => {
        fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
      });

      await waitFor(() => {
        expect(result.getByText('No suggestions available')).toBeInTheDocument();
      });
    });

    it('should not show "No suggestions available" when there are grouped suggestions', async () => {
      mockProvider.getSuggestions = vi
        .fn()
        .mockResolvedValue([{ value: 'grouped1', description: 'Grouped suggestion', group: 'TestGroup' }]);

      const result = renderWithContext(<TestComponent />);
      await act(async () => {
        fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
      });

      await waitFor(() => {
        expect(result.queryByText('No suggestions available')).not.toBeInTheDocument();
        expect(result.getByText('TestGroup')).toBeInTheDocument();
      });
    });

    it('should not render empty groups', async () => {
      mockProvider.getSuggestions = vi.fn().mockResolvedValue([
        { value: 'root1', description: 'Root suggestion' },
        { value: 'grouped1', description: 'Grouped suggestion', group: 'TestGroup' },
      ]);

      const result = renderWithContext(<TestComponent />);

      await act(async () => {
        fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
      });

      await waitFor(() => {
        expect(result.getByText('root1')).toBeInTheDocument();
        expect(result.getByText('TestGroup')).toBeInTheDocument();
      });

      // Filter suggestions to make TestGroup empty
      await act(async () => {
        const searchInput = result.getByRole('searchbox');
        fireEvent.change(searchInput!, { target: { value: 'root' } });
      });

      await waitFor(() => {
        expect(result.getByText('root1')).toBeInTheDocument();
        expect(result.queryByText('TestGroup')).not.toBeInTheDocument();
      });
    });
  });

  it('should handle async suggestion providers', async () => {
    const asyncProvider: SuggestionProvider = {
      id: 'async-provider',
      appliesTo: vi.fn().mockReturnValue(true),
      getSuggestions: vi.fn().mockImplementation(
        () =>
          new Promise((resolve) =>
            setTimeout(() => {
              resolve([{ value: 'async-suggestion' }]);
            }, 1_000),
          ),
      ),
    };
    getProvidersMock.mockReturnValue([asyncProvider]);
    // only the provider's delay; faking requestAnimationFrame would leave jsdom's frames stalled for later tests
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

    const result = renderWithContext(<TestComponent />);
    await act(async () => {
      fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
    });

    expect(result.queryByTestId('async-suggestion')).not.toBeInTheDocument();

    // Advance fake timers and flush all pending async work
    await act(async () => {
      await vi.runAllTimersAsync();
    });

    // Should eventually show async suggestions
    expect(result.getByTestId('suggestions-menu')).toBeInTheDocument();
  });

  it('should apply suggestion when clicked', async () => {
    const result = renderWithContext(<TestComponent />);

    await act(async () => {
      fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
    });

    await act(async () => {
      fireEvent.click(result.getByRole('menuitem', { name: 'suggestion1' }));
    });

    await waitFor(() => {
      expect(result.queryByTestId('suggestions-menu')).not.toBeInTheDocument();
      expect(setValueMock).toHaveBeenCalledWith('suggestion1');

      const inputElement = result.getByTestId('test-input') as HTMLInputElement;
      expect(inputElement.value).toBe('suggestion1');
    });
  });

  describe('search functionality', () => {
    it('should filter suggestions based on search input', async () => {
      const result = renderWithContext(<TestComponent />);

      // Open suggestions menu
      await act(async () => {
        fireEvent.focus(result.getByTestId('test-input'));
        fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
      });

      await waitFor(() => {
        expect(result.getByTestId('suggestions-menu')).toBeInTheDocument();
      });

      // Type in the search input to filter
      await act(async () => {
        const searchInput = result.getByRole('searchbox');
        expect(searchInput).toBeInTheDocument();

        fireEvent.change(searchInput!, { target: { value: '2' } });
      });

      await waitFor(() => {
        expect(result.getByText('group1')).toBeInTheDocument();
        expect(result.queryByRole('menuitem', { name: 'suggestion1' })).not.toBeInTheDocument();
      });
    });

    it('should clear the search input when Ctrl+Space is pressed', async () => {
      const result = renderWithContext(<TestComponent />);

      // Open suggestions menu
      await act(async () => {
        fireEvent.focus(result.getByTestId('test-input'));
        fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
      });

      await waitFor(() => {
        expect(result.getByTestId('suggestions-menu')).toBeInTheDocument();
      });

      const searchInput = result.getByRole('searchbox');
      expect(searchInput).toBeInTheDocument();

      await act(async () => {
        fireEvent.change(searchInput!, { target: { value: 'new search' } });
      });

      await waitFor(() => {
        expect((searchInput as HTMLInputElement).value).toBe('new search');
      });

      await act(async () => {
        fireEvent.keyDown(searchInput!, { code: 'Escape' });
      });

      // Open suggestions menu
      await act(async () => {
        fireEvent.focus(result.getByTestId('test-input'));
        fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
      });

      await waitFor(() => {
        expect((searchInput as HTMLInputElement).value).toBe('');
      });
    });
  });

  describe('search input focus on menu open', () => {
    let frameCallbacks: FrameRequestCallback[];

    beforeEach(() => {
      frameCallbacks = [];
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frameCallbacks.push(cb));
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    /** Fire the trigger, then run the queued animation frames as the browser would after React commits */
    const triggerAndFlushFrames = async (trigger: () => void) => {
      await act(async () => {
        trigger();
      });
      await act(async () => {
        for (const cb of frameCallbacks.splice(0)) cb(0);
      });
    };

    it('should focus the search input when the menu opens via Ctrl+Space', async () => {
      const result = renderWithContext(<TestComponent />);
      const input = result.getByTestId('test-input');

      await triggerAndFlushFrames(() => fireEvent.keyDown(input, { ctrlKey: true, code: 'Space' }));

      expect(document.activeElement).toBe(result.getByRole('searchbox'));
    });

    it('should focus the search input when the menu opens via openSuggestions()', async () => {
      const result = renderWithContext(<TestComponent />);
      const openButton = result.getByRole('button', { name: 'Open suggestions' });

      await triggerAndFlushFrames(() => fireEvent.click(openButton));

      expect(document.activeElement).toBe(result.getByRole('searchbox'));
    });

    it('should not focus the search input when openSuggestions() closes the menu', async () => {
      const result = renderWithContext(<TestComponent />);
      const openButton = result.getByRole('button', { name: 'Open suggestions' });
      await triggerAndFlushFrames(() => fireEvent.click(openButton));
      const focusSpy = vi.spyOn(result.getByRole('searchbox'), 'focus');

      await triggerAndFlushFrames(() => fireEvent.click(openButton));

      expect(result.queryByTestId('suggestions-menu')).not.toBeInTheDocument();
      expect(focusSpy).not.toHaveBeenCalled();
    });
  });

  describe('keyboard', () => {
    const openWithCtrlSpace = async (result: ReturnType<typeof renderWithContext>) => {
      await act(async () => {
        fireEvent.keyDown(result.getByTestId('test-input'), { ctrlKey: true, code: 'Space' });
      });
      await waitFor(() => {
        expect(result.getByTestId('suggestions-menu')).toBeInTheDocument();
      });
    };

    it('opens the suggestions with Alt+Escape too', async () => {
      const result = renderWithContext(<TestComponent />);

      await act(async () => {
        fireEvent.keyDown(result.getByTestId('test-input'), { altKey: true, code: 'Escape', key: 'Escape' });
      });

      await waitFor(() => {
        expect(result.getByTestId('suggestions-menu')).toBeInTheDocument();
      });
    });

    it('moves from the search field to the first suggestion with ArrowDown', async () => {
      const result = renderWithContext(<TestComponent />);
      await openWithCtrlSpace(result);
      const firstSuggestion = await result.findByRole('menuitem', { name: 'suggestion1' });
      const focus = vi.spyOn(firstSuggestion, 'focus');

      fireEvent.keyDown(result.getByRole('searchbox'), { key: 'ArrowDown' });

      expect(focus).toHaveBeenCalled();
    });

    it('closes the suggestions with Escape on a suggestion', async () => {
      const result = renderWithContext(<TestComponent />);
      await openWithCtrlSpace(result);

      await act(async () => {
        fireEvent.keyDown(await result.findByRole('menuitem', { name: 'suggestion1' }), { key: 'Escape' });
      });

      await waitFor(() => {
        expect(result.queryByTestId('suggestions-menu')).not.toBeInTheDocument();
      });
      expect(setValueMock).not.toHaveBeenCalled();
    });
  });

  describe('leaving the suggestions', () => {
    const openByDoubleClick = async (result: ReturnType<typeof renderWithContext>) => {
      const user = userEvent.setup();
      await user.dblClick(result.getByTestId('test-input'));
      // opening moves the focus into the search field in the next frame; later steps must not race it
      await waitFor(() => {
        expect(result.getByTestId('suggestions-menu-search-input')).toHaveFocus();
      });
      return user;
    };

    it.each([
      ['a group of suggestions', () => undefined, 'group1'],
      ['the note that there are none', () => vi.fn().mockResolvedValue([]), 'No suggestions available'],
    ] as [string, () => Mock | undefined, string][])(
      'closes them on Escape on %s and moves the focus back to their input',
      async (_entry, suggestionsOverride, entryName) => {
        const override = suggestionsOverride();
        if (override) mockProvider.getSuggestions = override;
        const result = renderWithContext(<TestComponent />);
        await openByDoubleClick(result);
        const entry = await result.findByRole('menuitem', { name: entryName });

        fireEvent.keyDown(entry, { key: 'Escape', code: 'Escape' });

        expect(result.queryByTestId('suggestions-menu')).not.toBeInTheDocument();
        await waitFor(() => {
          expect(result.getByTestId('test-input')).toHaveFocus();
        });
      },
    );

    it('closes them when the focus moves to another element without a pointer', async () => {
      const result = renderWithContext(<TestComponent />);
      await openByDoubleClick(result);
      const secondaryButton = result.getByRole('button', { name: 'Secondary focus' });
      act(() => {
        result.getByRole('searchbox').focus();
      });

      act(() => {
        secondaryButton.focus();
      });

      expect(result.queryByTestId('suggestions-menu')).not.toBeInTheDocument();
      expect(secondaryButton).toHaveFocus();
    });

    it('leaves the focus where it moved when they close', async () => {
      const result = renderWithContext(<TestComponent />);
      const user = await openByDoubleClick(result);
      const secondaryButton = result.getByRole('button', { name: 'Secondary focus' });

      await user.click(secondaryButton);

      expect(secondaryButton).toHaveFocus();
    });

    it('closes them on a click outside, on something that takes no focus', async () => {
      const result = renderWithContext(<TestComponent />);
      const user = await openByDoubleClick(result);

      await user.click(result.getByText('Outside the field'));

      expect(result.queryByTestId('suggestions-menu')).not.toBeInTheDocument();
    });

    it('closes them when the focus leaves their input', async () => {
      const result = renderWithContext(<TestComponent />);
      const user = await openByDoubleClick(result);
      await user.click(result.getByTestId('test-input'));

      await user.tab();

      expect(result.getByRole('button', { name: 'Secondary focus' })).toHaveFocus();
      expect(result.queryByTestId('suggestions-menu')).not.toBeInTheDocument();
    });

    it('closes them on a click on their trigger, which toggles them', async () => {
      const result = renderWithContext(<TestComponent />);
      const user = await openByDoubleClick(result);

      await user.click(result.getByRole('button', { name: 'Open suggestions' }));

      expect(result.queryByTestId('suggestions-menu')).not.toBeInTheDocument();
    });

    it('keeps them open while the focus moves within them', async () => {
      const result = renderWithContext(<TestComponent />);
      const user = await openByDoubleClick(result);

      await user.click(await result.findByRole('menuitem', { name: 'group1' }));
      await user.click(result.getByRole('searchbox'));

      expect(result.getByTestId('suggestions-menu')).toBeInTheDocument();
    });

    it('keeps them open when their input is clicked', async () => {
      const result = renderWithContext(<TestComponent />);
      const user = await openByDoubleClick(result);

      await user.click(result.getByTestId('test-input'));

      expect(result.getByTestId('suggestions-menu')).toBeInTheDocument();
    });
  });

  it.each([
    ['disabled', { disabled: true }],
    ['read-only', { readOnly: true }],
  ])('does not open the suggestions of a %s input', async (_, inputProps) => {
    const result = renderWithContext(<TestComponent {...inputProps} />);

    await act(async () => {
      fireEvent.click(result.getByRole('button', { name: 'Open suggestions' }));
    });

    expect(result.queryByTestId('suggestions-menu')).not.toBeInTheDocument();
  });
});
