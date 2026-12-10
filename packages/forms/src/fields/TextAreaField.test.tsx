import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { ReactNode, useMemo, useState } from 'react';
import type { Mock } from 'vitest';

import { ModelContextProvider } from '../providers/ModelProvider';
import { SchemaProvider } from '../providers/SchemaProvider';
import { SuggestionContext } from '../providers/SuggestionRegistryProvider';
import { ROOT_PATH } from '../utils';
import { TextAreaField } from './TextAreaField';

const StatefulSuggestionProvider = ({ children, getProviders }: { children: ReactNode; getProviders: Mock }) => {
  const [currentOpenMenu, setCurrentOpenMenu] = useState<string | null>(null);
  const contextValue = useMemo(
    () => ({ getProviders, currentOpenMenu, setCurrentOpenMenu }),
    [getProviders, currentOpenMenu],
  );
  return <SuggestionContext.Provider value={contextValue}>{children}</SuggestionContext.Provider>;
};

describe('TextAreaField', () => {
  const mockSuggestionProvider = {
    id: 'test-provider',
    appliesTo: vi.fn().mockReturnValue(true),
    getSuggestions: vi.fn().mockResolvedValue([
      { value: 'test-suggestion-1', description: 'First test suggestion' },
      { value: 'test-suggestion-2', description: 'Second test suggestion' },
    ]),
  };

  const getProvidersMock = vi.fn().mockReturnValue([mockSuggestionProvider]);

  const renderWithSuggestions = (children: React.ReactNode) => {
    return render(<StatefulSuggestionProvider getProviders={getProvidersMock}>{children}</StatefulSuggestionProvider>);
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should render', () => {
    const { container } = render(
      <ModelContextProvider model="Value" onPropertyChange={vi.fn()}>
        <TextAreaField propName={ROOT_PATH} />
      </ModelContextProvider>,
    );

    expect(container).toMatchSnapshot();
  });

  it('should render when the model value is null', () => {
    const { container } = render(
      <ModelContextProvider model={{ description: null }} onPropertyChange={vi.fn()}>
        <TextAreaField propName="#.description" />
      </ModelContextProvider>,
    );

    const input = container.querySelector('textarea');
    expect(input).toBeInTheDocument();
    expect(input).toHaveValue('');
    expect(input).toHaveAttribute('rows', '2');
  });

  it('should set 2 rows by default', () => {
    const wrapper = render(
      <ModelContextProvider model="Value" onPropertyChange={vi.fn()}>
        <TextAreaField propName={ROOT_PATH} />
      </ModelContextProvider>,
    );

    const input = wrapper.getByRole('textbox');
    expect(input).toHaveAttribute('rows', '2');
  });

  it('should set the appropriate amount of rows', () => {
    const model = `Line 1
      Line 2
      Line 3
      Line 4`;

    const wrapper = render(
      <ModelContextProvider model={model} onPropertyChange={vi.fn()}>
        <TextAreaField propName={ROOT_PATH} />
      </ModelContextProvider>,
    );

    const input = wrapper.getByRole('textbox');
    expect(input).toHaveAttribute('rows', '4');
  });

  it('should set the appropriate placeholder', () => {
    const wrapper = render(
      <ModelContextProvider model={undefined} onPropertyChange={vi.fn()}>
        <SchemaProvider schema={{ type: 'string', default: 'Default Value' }}>
          <TextAreaField propName={ROOT_PATH} />
        </SchemaProvider>
      </ModelContextProvider>,
    );

    const input = wrapper.getByRole('textbox');
    expect(input).toHaveAttribute('placeholder', 'Default Value');
  });

  it('should notify when the value changes', () => {
    const onPropertyChangeSpy = vi.fn();

    const wrapper = render(
      <ModelContextProvider model="Value" onPropertyChange={onPropertyChangeSpy}>
        <TextAreaField propName={ROOT_PATH} />
      </ModelContextProvider>,
    );

    const input = wrapper.getByRole('textbox');
    act(() => {
      fireEvent.change(input, { target: { value: 'New Value' } });
    });

    expect(onPropertyChangeSpy).toHaveBeenCalledTimes(1);
    expect(onPropertyChangeSpy).toHaveBeenCalledWith(ROOT_PATH, 'New Value');
  });

  it('should clear the input when using the clear button', async () => {
    const onPropertyChangeSpy = vi.fn();

    const wrapper = render(
      <ModelContextProvider model="Value" onPropertyChange={onPropertyChangeSpy}>
        <TextAreaField propName={ROOT_PATH} />
      </ModelContextProvider>,
    );

    const fieldActions = wrapper.getByTestId(`${ROOT_PATH}__field-actions`);
    act(() => {
      fireEvent.click(fieldActions);
    });

    const clearButton = await wrapper.findByTestId(`${ROOT_PATH}__clear`);
    act(() => {
      fireEvent.click(clearButton);
    });

    expect(onPropertyChangeSpy).toHaveBeenCalledTimes(1);
    expect(onPropertyChangeSpy).toHaveBeenCalledWith(ROOT_PATH, undefined);
  });

  it('should call the onRemove callback if provided when using the clear button', async () => {
    const onRemoveSpy = vi.fn();

    const wrapper = render(
      <ModelContextProvider model="Value" onPropertyChange={vi.fn()}>
        <TextAreaField propName={ROOT_PATH} onRemove={onRemoveSpy} />
      </ModelContextProvider>,
    );

    const fieldActions = wrapper.getByTestId(`${ROOT_PATH}__field-actions`);
    act(() => {
      fireEvent.click(fieldActions);
    });

    const clearButton = await wrapper.findByTestId(`${ROOT_PATH}__clear`);
    act(() => {
      fireEvent.click(clearButton);
    });

    expect(onRemoveSpy).toHaveBeenCalledTimes(1);
  });

  it('shows suggestions when Ctrl+Space is pressed', async () => {
    const onPropertyChangeSpy = vi.fn();

    const wrapper = renderWithSuggestions(
      <ModelContextProvider model="" onPropertyChange={onPropertyChangeSpy}>
        <TextAreaField propName={ROOT_PATH} />
      </ModelContextProvider>,
    );

    await act(async () => {
      const input = wrapper.getByRole('textbox');
      input.focus();
      fireEvent.keyDown(input, { code: 'Space', ctrlKey: true });
    });

    await waitFor(() => {
      expect(wrapper.getByTestId('suggestions-menu')).toBeInTheDocument();
    });

    expect(wrapper.getByRole('menuitem', { name: 'test-suggestion-1' })).toBeInTheDocument();
    expect(wrapper.getByRole('menuitem', { name: 'test-suggestion-2' })).toBeInTheDocument();
  });

  it.each([
    ['wraps a plain value in RAW()', 'a+b', 'RAW(a+b)'],
    ['unwraps a RAW() value', 'RAW(a+b)', 'a+b'],
  ])('%s with the RAW toggle', async (_, model, expected) => {
    const onPropertyChangeSpy = vi.fn();
    const wrapper = render(
      <ModelContextProvider model={model} onPropertyChange={onPropertyChangeSpy}>
        <TextAreaField propName={ROOT_PATH} />
      </ModelContextProvider>,
    );
    act(() => {
      fireEvent.click(wrapper.getByTestId(`${ROOT_PATH}__field-actions`));
    });

    const toggle = await wrapper.findByTestId(`${ROOT_PATH}__toRaw`);
    act(() => {
      fireEvent.click(toggle);
    });

    expect(onPropertyChangeSpy).toHaveBeenCalledWith(ROOT_PATH, expected);
  });
});
