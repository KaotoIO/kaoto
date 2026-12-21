import { act, render, screen } from '@testing-library/react';

import { DocumentType } from '../../models/datamapper/document';
import { IOverrideRestorationReport } from '../../models/datamapper/metadata';
import { FieldOverrideVariant } from '../../models/datamapper/types';
import { UnrestoredOverridesAlert } from './UnrestoredOverridesAlert';

describe('UnrestoredOverridesAlert', () => {
  const report: IOverrideRestorationReport = {
    documentType: DocumentType.PARAM,
    documentId: 'orderId',
    failures: [
      {
        kind: 'typeOverride',
        override: { schemaPath: '/a', type: 'x:T', originalType: 'xs:string', variant: FieldOverrideVariant.FORCE },
        reason: 'unreadableType',
      },
      {
        kind: 'choiceSelection',
        override: { schemaPath: '/b/{choice:0}', selectedMemberIndex: 3 },
        reason: 'missingMember',
      },
      {
        kind: 'substitution',
        override: { schemaPath: '/c', name: 'ns0:Cat', originalName: 'ns0:Animal' },
        reason: 'unknownSubstitute',
      },
      {
        kind: 'typeOverride',
        override: { schemaPath: '/d', type: 'xs:int', originalType: 'xs:string', variant: FieldOverrideVariant.SAFE },
        reason: 'unresolved',
      },
    ],
  };

  it('names the count and the document in the title, and offers to discard them all', () => {
    render(<UnrestoredOverridesAlert report={report} onDiscard={vi.fn()} onClose={vi.fn()} />);

    // "Field settings", so the alert does not read as being about the DataMapper Settings dialog.
    expect(screen.getByText(/4 field settings could not be restored in Parameter "orderId"/)).toBeInTheDocument();
    expect(screen.getByText('Discard these field settings')).toBeInTheDocument();
  });

  it('names the document in the toggle and in Discard, so several alerts can be told apart', () => {
    render(<UnrestoredOverridesAlert report={report} onDiscard={vi.fn()} onClose={vi.fn()} />);

    expect(
      screen.getByRole('button', { name: 'Details: 4 field settings could not be restored in Parameter "orderId"' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Discard these field settings in Parameter "orderId"' }),
    ).toBeInTheDocument();
  });

  it('lists every setting by the menu action that creates it, with its saved value and reason', async () => {
    render(<UnrestoredOverridesAlert report={report} onDiscard={vi.fn()} onClose={vi.fn()} />);

    await act(async () => {
      screen.getByRole('button', { name: /^Details:/ }).click();
    });

    // The saved value is shown because Discard removes it from `.kaoto`: this is where the user
    // reads what to reapply.
    expect(
      screen.getByText('Override Field on "/a" (type x:T): the saved type cannot be resolved against this schema'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Select Member on "/b/{choice:0}" (member index 3): the choice no longer has the selected member',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'Override Field / Select Substitute on "/c" (substitute ns0:Cat): ' +
          'the saved substitute is no longer among the available elements',
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Override Field on "/d" (type xs:int): nothing in the schema matches this path any more'),
    ).toBeInTheDocument();
  });

  it('reports the discard and the close separately', () => {
    const onDiscard = vi.fn();
    const onClose = vi.fn();
    render(<UnrestoredOverridesAlert report={report} onDiscard={onDiscard} onClose={onClose} />);

    act(() => {
      screen.getByRole('button', { name: /^Discard these field settings/ }).click();
    });
    expect(onDiscard).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      screen.getByRole('button', { name: /close warning alert/i }).click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
