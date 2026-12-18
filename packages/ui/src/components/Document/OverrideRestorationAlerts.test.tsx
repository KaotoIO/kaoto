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

    expect(screen.getByText(/7 saved settings could not be restored in Parameter "orderId"/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard these settings' })).toBeInTheDocument();
  });

  it('lists every setting by the menu action that creates it, with its reason', async () => {
    render(<UnrestoredOverridesAlert report={report} onDiscard={vi.fn()} onClose={vi.fn()} />);

    await act(async () => {
      screen.getByRole('button', { name: /alert details/i }).click();
    });

    expect(
      screen.getByText('Override Field on "/a": the saved type cannot be resolved against this schema'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Select Member on "/b/{choice:0}": the choice no longer has the selected member'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Select Substitute on "/c": the saved substitute is no longer among the available elements'),
    ).toBeInTheDocument();
    expect(screen.getByText('Override Field on "/d": the schema no longer contains this field')).toBeInTheDocument();
    expect(screen.getByText(/Override Field on "\/e": the schema changed and more than one field/)).toBeInTheDocument();
    expect(screen.getByText(/Override Field on "\/f": the search for this field grew too large/)).toBeInTheDocument();
    expect(
      screen.getByText(/Override Field on "\/g": the schema changed and another saved setting/),
    ).toBeInTheDocument();
  });

  it('reports the discard and the close separately', () => {
    const onDiscard = vi.fn();
    const onClose = vi.fn();
    render(<UnrestoredOverridesAlert report={report} onDiscard={onDiscard} onClose={onClose} />);

    act(() => {
      screen.getByRole('button', { name: 'Discard these settings' }).click();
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

    expect(screen.getByText(/2 saved settings were restored at a new location in Source body/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep the new locations' })).toBeInTheDocument();
  });

  it('speaks of a single setting in the singular', () => {
    render(<RelocatedOverridesAlert report={report(1)} onKeep={vi.fn()} onClose={vi.fn()} />);

    expect(screen.getByText(/1 saved setting was restored at a new location in Source body/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep the new location' })).toBeInTheDocument();
  });

  it('lists where each setting moved from and to', async () => {
    render(<RelocatedOverridesAlert report={report(2)} onKeep={vi.fn()} onClose={vi.fn()} />);

    await act(async () => {
      screen.getByRole('button', { name: /alert details/i }).click();
    });

    expect(
      screen.getByText('Override Field moved from "/Root/{choice:0}/email" to "/Root/{choice:1}/email"'),
    ).toBeInTheDocument();
    expect(screen.getByText('Select Member moved from "/Root/{choice:0}" to "/Root/{choice:1}"')).toBeInTheDocument();
  });

  it('reports the keep and the close separately', () => {
    const onKeep = vi.fn();
    const onClose = vi.fn();
    render(<RelocatedOverridesAlert report={report(2)} onKeep={onKeep} onClose={onClose} />);

    act(() => {
      screen.getByRole('button', { name: 'Keep the new locations' }).click();
    });
    expect(onKeep).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      screen.getByRole('button', { name: /close info alert/i }).click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
