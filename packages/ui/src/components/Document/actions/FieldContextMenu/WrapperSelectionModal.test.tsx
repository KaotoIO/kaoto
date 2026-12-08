import { fireEvent, render, screen, within } from '@testing-library/react';

import { IWrapperCandidate } from '../../../../models/datamapper/field-action';
import { Types } from '../../../../models/datamapper/types';
import { WrapperSelectionModal, WrapperSelectionModalProps } from './WrapperSelectionModal';

function makeCandidates(count: number): IWrapperCandidate[] {
  return Array.from({ length: count }, (_, i) => ({
    key: `key-${i}`,
    label: `Candidate ${i}`,
    typeBadge: Types.String,
    description: i % 2 === 0 ? `Description for ${i}` : undefined,
    children:
      i % 3 === 0
        ? [
            { name: 'child1', typeLabel: 'xs:string' },
            { name: 'child2', typeLabel: 'xs:int' },
          ]
        : undefined,
    selection: { memberIndex: i },
  }));
}

function renderModal(overrides: Partial<WrapperSelectionModalProps> = {}) {
  const defaultProps: WrapperSelectionModalProps = {
    isOpen: true,
    title: 'Select substitute for Animal',
    description: 'Choose a concrete element for Animal',
    testId: 'test-modal',
    candidates: makeCandidates(3),
    selectedKey: null,
    onSelect: vi.fn(),
    onClose: vi.fn(),
  };
  const props = { ...defaultProps, ...overrides };
  render(<WrapperSelectionModal {...props} />);
  return props;
}

describe('WrapperSelectionModal', () => {
  it('should render modal with title and description', () => {
    renderModal();
    expect(screen.getByText('Select substitute for Animal')).toBeInTheDocument();
    expect(screen.getByText('Choose a concrete element for Animal')).toBeInTheDocument();
  });

  it('should render all candidates as radio buttons', () => {
    renderModal();
    expect(screen.getByText('Candidate 0')).toBeInTheDocument();
    expect(screen.getByText('Candidate 1')).toBeInTheDocument();
    expect(screen.getByText('Candidate 2')).toBeInTheDocument();
  });

  it('should show type badge for each candidate', () => {
    renderModal();
    const badges = screen.getAllByText(Types.String);
    expect(badges).toHaveLength(3);
  });

  it('should show an empty details pane when nothing is selected', () => {
    renderModal();
    const details = screen.getByTestId('test-modal-details');
    expect(within(details).getByText('Select a candidate to see its details.')).toBeInTheDocument();
    expect(screen.queryByText('Description for 0')).not.toBeInTheDocument();
    expect(screen.queryByText('child1')).not.toBeInTheDocument();
  });

  it('should show description and fields of the selected candidate in the details pane', () => {
    renderModal();

    fireEvent.click(screen.getByTestId('wrapper-radio-key-0'));

    const details = screen.getByTestId('test-modal-details');
    expect(within(details).getByText('Candidate 0')).toBeInTheDocument();
    expect(within(details).getByText('Description for 0')).toBeInTheDocument();
    expect(within(details).getByText('Fields')).toBeInTheDocument();
    expect(within(details).getByText('child1')).toBeInTheDocument();
    expect(within(details).getByText('child2')).toBeInTheDocument();
    expect(within(details).getByText('xs:int')).toBeInTheDocument();
  });

  it('should show the qualified type name in the details pane and the type category in the list', () => {
    const candidates: IWrapperCandidate[] = [
      {
        key: 'email',
        label: 'Email',
        typeBadge: Types.Container,
        typeLabel: 'tns:Email_t',
        selection: { memberIndex: 0, substituteQName: 'tns:Email' },
      },
    ];
    renderModal({ candidates });

    fireEvent.click(screen.getByTestId('wrapper-radio-email'));

    const details = screen.getByTestId('test-modal-details');
    expect(within(details).getByText('tns:Email_t')).toBeInTheDocument();
    expect(within(details).queryByText(Types.Container)).not.toBeInTheDocument();
    expect(within(screen.getByTestId('test-modal')).getByText(Types.Container)).toBeInTheDocument();
  });

  it('should not place aria-live on the details pane to prevent screen reader flooding', () => {
    renderModal();
    expect(screen.getByTestId('test-modal-details')).not.toHaveAttribute('aria-live');
  });

  it('should clear details and disable Confirm when the selected candidate is filtered out', () => {
    renderModal({ candidates: makeCandidates(15) });
    const searchInput = screen.getByPlaceholderText('Filter candidates...');

    fireEvent.click(screen.getByTestId('wrapper-radio-key-0'));
    const confirmBtn = screen.getByText('Confirm').closest('button')!;
    expect(confirmBtn).toBeEnabled();
    const details = screen.getByTestId('test-modal-details');
    expect(within(details).getByText('Candidate 0')).toBeInTheDocument();

    // Filter out Candidate 0
    fireEvent.change(searchInput, { target: { value: 'Candidate 1' } });
    expect(screen.queryByText('Candidate 0')).not.toBeInTheDocument();
    expect(confirmBtn).toBeDisabled();
    expect(within(details).getByText('Select a candidate to see its details.')).toBeInTheDocument();

    // Clearing the filter restores the visible selection and details
    fireEvent.change(searchInput, { target: { value: '' } });
    expect(within(screen.getByTestId('test-modal')).getByText('Candidate 0')).toBeInTheDocument();
    expect(confirmBtn).toBeEnabled();
    expect(within(details).getByText('Candidate 0')).toBeInTheDocument();
  });

  it('should ignore Escape when event is defaultPrevented during keyboard resizing', () => {
    const props = renderModal();
    const preventedEscape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    preventedEscape.preventDefault();
    document.body.dispatchEvent(preventedEscape);
    expect(props.onClose).not.toHaveBeenCalled();

    const normalEscape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    document.body.dispatchEvent(normalEscape);
    expect(props.onClose).toHaveBeenCalled();
  });

  it('should update the details pane when the selection changes', () => {
    renderModal();

    fireEvent.click(screen.getByTestId('wrapper-radio-key-0'));
    fireEvent.click(screen.getByTestId('wrapper-radio-key-2'));

    const details = screen.getByTestId('test-modal-details');
    expect(within(details).getByText('Candidate 2')).toBeInTheDocument();
    expect(within(details).getByText('Description for 2')).toBeInTheDocument();
    expect(within(details).queryByText('Description for 0')).not.toBeInTheDocument();
    expect(within(details).queryByText('child1')).not.toBeInTheDocument();
  });

  it('should render multiple child rows with identical name and typeLabel without duplicate-key warnings', () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const candidates: IWrapperCandidate[] = [
        {
          key: 'dup',
          label: 'Notification',
          typeBadge: Types.Container,
          children: [
            { name: 'a | b', typeLabel: 'choice' },
            { name: 'a | b', typeLabel: 'choice' },
          ],
          selection: { memberIndex: 0 },
        },
      ];
      renderModal({ candidates });

      fireEvent.click(screen.getByTestId('wrapper-radio-dup'));

      const details = screen.getByTestId('test-modal-details');
      expect(within(details).getAllByText('a | b')).toHaveLength(2);
      expect(within(details).getAllByText('choice')).toHaveLength(2);
      expect(consoleErrorSpy).not.toHaveBeenCalled();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });

  it('should show a fallback when the selected candidate has no details', () => {
    renderModal();

    fireEvent.click(screen.getByTestId('wrapper-radio-key-1'));

    const details = screen.getByTestId('test-modal-details');
    expect(within(details).getByText('Candidate 1')).toBeInTheDocument();
    expect(within(details).getByText('No additional details available.')).toBeInTheDocument();
  });

  it('should show details of the pre-selected candidate', () => {
    renderModal({ selectedKey: 'key-2' });
    const details = screen.getByTestId('test-modal-details');
    expect(within(details).getByText('Description for 2')).toBeInTheDocument();
  });

  it('should render the candidate list and details in resizable split panels', () => {
    renderModal();
    expect(screen.getByRole('slider', { name: 'Resize panels' })).toBeInTheDocument();
  });

  it('should not show SearchInput when candidates <= 10', () => {
    renderModal({ candidates: makeCandidates(5) });
    expect(screen.queryByPlaceholderText('Filter candidates...')).not.toBeInTheDocument();
  });

  it('should show SearchInput when candidates > 10', () => {
    renderModal({ candidates: makeCandidates(15) });
    expect(screen.getByPlaceholderText('Filter candidates...')).toBeInTheDocument();
  });

  it('should filter candidates with SearchInput', () => {
    renderModal({ candidates: makeCandidates(15) });
    const searchInput = screen.getByPlaceholderText('Filter candidates...');

    fireEvent.change(searchInput, { target: { value: 'Candidate 1' } });

    expect(screen.getByText('Candidate 1')).toBeInTheDocument();
    expect(screen.getByText('Candidate 10')).toBeInTheDocument();
    expect(screen.queryByText('Candidate 2')).not.toBeInTheDocument();
  });

  it('should show no-results message when filter matches nothing', () => {
    renderModal({ candidates: makeCandidates(15) });
    const searchInput = screen.getByPlaceholderText('Filter candidates...');

    fireEvent.change(searchInput, { target: { value: 'nonexistent' } });

    expect(screen.getByText('No candidates match the filter.')).toBeInTheDocument();
  });

  it('should disable Confirm button when no selection', () => {
    renderModal();
    const confirmBtn = screen.getByText('Confirm').closest('button')!;
    expect(confirmBtn).toBeDisabled();
  });

  it('should enable Confirm button when a radio is selected', () => {
    renderModal();

    fireEvent.click(screen.getByTestId('wrapper-radio-key-0'));

    const confirmBtn = screen.getByText('Confirm').closest('button')!;
    expect(confirmBtn).toBeEnabled();
  });

  it('should pre-select the given selectedKey', () => {
    renderModal({ selectedKey: 'key-1' });
    const radioInput = document.getElementById('wrapper-radio-key-1') as HTMLInputElement;
    expect(radioInput.checked).toBe(true);
    const confirmBtn = screen.getByText('Confirm').closest('button')!;
    expect(confirmBtn).toBeEnabled();
  });

  it('should call onSelect with correct MemberSelection on Confirm', () => {
    const props = renderModal();

    fireEvent.click(screen.getByTestId('wrapper-radio-key-2'));
    fireEvent.click(screen.getByText('Confirm'));

    expect(props.onSelect).toHaveBeenCalledWith({ memberIndex: 2 });
    expect(props.onClose).toHaveBeenCalled();
  });

  it('should call onClose when Cancel is clicked', () => {
    const props = renderModal();

    fireEvent.click(screen.getByText('Cancel'));

    expect(props.onClose).toHaveBeenCalled();
    expect(props.onSelect).not.toHaveBeenCalled();
  });

  it('should adapt title for choice wrapper type', () => {
    renderModal({
      title: 'Select member for Address',
      description: 'Choose a member for Address',
    });
    expect(screen.getByText('Select member for Address')).toBeInTheDocument();
    expect(screen.getByText('Choose a member for Address')).toBeInTheDocument();
  });

  it('should handle candidates with substituteQName', () => {
    const candidates: IWrapperCandidate[] = [
      {
        key: '0:ns:Cat',
        label: 'Cat',
        typeBadge: Types.Container,
        selection: { memberIndex: 0, substituteQName: 'ns:Cat' },
      },
      {
        key: '0:ns:Dog',
        label: 'Dog',
        typeBadge: Types.Container,
        selection: { memberIndex: 0, substituteQName: 'ns:Dog' },
      },
    ];
    const props = renderModal({ candidates });

    fireEvent.click(screen.getByTestId('wrapper-radio-0:ns:Cat'));
    fireEvent.click(screen.getByText('Confirm'));

    expect(props.onSelect).toHaveBeenCalledWith({ memberIndex: 0, substituteQName: 'ns:Cat' });
  });

  it('should render empty candidate list', () => {
    renderModal({ candidates: [] });
    expect(screen.getByText('No candidates available.')).toBeInTheDocument();
    const confirmBtn = screen.getByText('Confirm').closest('button')!;
    expect(confirmBtn).toBeDisabled();
  });
});
