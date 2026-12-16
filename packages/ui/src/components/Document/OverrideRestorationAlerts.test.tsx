import { act, render, screen } from '@testing-library/react';

import { DocumentType } from '../../models/datamapper/document';
import { IFieldTypeOverride, IOverrideRestorationReport } from '../../models/datamapper/metadata';
import { FieldOverrideVariant } from '../../models/datamapper/types';
import { RelocatedOverridesAlert, UnrestoredOverridesAlert } from './OverrideRestorationAlerts';

const typeOverride = (schemaPath: string): IFieldTypeOverride => ({
  schemaPath,
  type: 'xs:int',
  originalType: 'xs:string',
  variant: FieldOverrideVariant.FORCE,
});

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
      { kind: 'typeOverride', override: typeOverride('/e'), reason: 'ambiguous' },
      { kind: 'typeOverride', override: typeOverride('/f'), reason: 'searchExhausted' },
      { kind: 'typeOverride', override: typeOverride('/g'), reason: 'conflict' },
    ],
    relocated: [],
  };

  it('names the count and the document in the title, and offers to discard them all', () => {
    render(<UnrestoredOverridesAlert report={report} onDiscard={vi.fn()} onClose={vi.fn()} />);

    // "Field settings", so the alert does not read as being about the DataMapper Settings dialog.
    expect(screen.getByText(/7 field settings could not be restored in Parameter "orderId"/)).toBeInTheDocument();
    expect(screen.getByText('Discard these field settings')).toBeInTheDocument();
  });

  it('names the document in the toggle and in Discard, so several alerts can be told apart', () => {
    render(<UnrestoredOverridesAlert report={report} onDiscard={vi.fn()} onClose={vi.fn()} />);

    expect(
      screen.getByRole('button', { name: 'Details: 7 field settings could not be restored in Parameter "orderId"' }),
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
    expect(
      screen.getByText(/Override Field on "\/e" \(type xs:int\): the schema changed and more than one field/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Override Field on "\/f" \(type xs:int\): the search for this field grew too large/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Override Field on "\/g" \(type xs:int\): the schema changed and another saved setting/),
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

describe('RelocatedOverridesAlert', () => {
  const report = (count: number): IOverrideRestorationReport => ({
    documentType: DocumentType.SOURCE_BODY,
    documentId: 'Body',
    failures: [],
    relocated: [
      {
        kind: 'typeOverride',
        override: typeOverride('/Root/{choice:1}/email'),
        from: '/Root/{choice:0}/email',
      },
      {
        kind: 'choiceSelection',
        override: { schemaPath: '/Root/{choice:1}', selectedMemberIndex: 1 },
        from: '/Root/{choice:0}',
      },
    ].slice(0, count) as IOverrideRestorationReport['relocated'],
  });

  it('names the count and the document in the title, and offers to keep the new locations', () => {
    render(<RelocatedOverridesAlert report={report(2)} onKeep={vi.fn()} onClose={vi.fn()} />);

    expect(screen.getByText(/2 field settings were restored at a new location in Source body/)).toBeInTheDocument();
    expect(screen.getByText('Keep the new locations')).toBeInTheDocument();
  });

  it('speaks of a single setting in the singular', () => {
    render(<RelocatedOverridesAlert report={report(1)} onKeep={vi.fn()} onClose={vi.fn()} />);

    expect(screen.getByText(/1 field setting was restored at a new location in Source body/)).toBeInTheDocument();
    expect(screen.getByText('Keep the new location')).toBeInTheDocument();
  });

  it('names the document in the toggle and in Keep, so several alerts can be told apart', () => {
    render(<RelocatedOverridesAlert report={report(2)} onKeep={vi.fn()} onClose={vi.fn()} />);

    expect(
      screen.getByRole('button', { name: 'Details: 2 field settings were restored at a new location in Source body' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep the new locations in Source body' })).toBeInTheDocument();
  });

  it('lists where each setting moved from and to, with its saved value', async () => {
    render(<RelocatedOverridesAlert report={report(2)} onKeep={vi.fn()} onClose={vi.fn()} />);

    await act(async () => {
      screen.getByRole('button', { name: /^Details:/ }).click();
    });

    expect(
      screen.getByText('Override Field (type xs:int) moved from "/Root/{choice:0}/email" to "/Root/{choice:1}/email"'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Select Member (member index 1) moved from "/Root/{choice:0}" to "/Root/{choice:1}"'),
    ).toBeInTheDocument();
  });

  it('reports the keep and the close separately', () => {
    const onKeep = vi.fn();
    const onClose = vi.fn();
    render(<RelocatedOverridesAlert report={report(2)} onKeep={onKeep} onClose={onClose} />);

    act(() => {
      screen.getByRole('button', { name: /^Keep the new locations/ }).click();
    });
    expect(onKeep).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      screen.getByRole('button', { name: /close info alert/i }).click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
