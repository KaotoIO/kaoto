import './ExportDocument.scss';

import { Download } from '@carbon/icons-react';
import { Button } from '@patternfly/react-core';
import { FunctionComponent, lazy, Suspense, useState } from 'react';

import { Loading } from '../../../Loading';

// The preview brings in the Markdown and zip libraries: load them once it is opened, not when the editor starts
const ExportDocumentPreviewModal = lazy(async () => {
  const { ExportDocumentPreviewModal: component } = await import('./ExportDocumentPreviewModal');
  return { default: component };
});

export const ExportDocument: FunctionComponent = () => {
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);

  const onOpenPreview = async () => {
    setIsModalOpen(true);
  };

  return (
    <>
      <Button
        icon={<Download />}
        title="Generate Route Documentation"
        onClick={onOpenPreview}
        variant="control"
        data-testid="documentationPreviewButton"
      />
      {isModalOpen && (
        <Suspense
          fallback={
            <Loading withOverlay description="Loading markdown preview" data-testid="Loading markdown preview" />
          }
        >
          <ExportDocumentPreviewModal
            onClose={() => {
              setIsModalOpen(false);
            }}
          />
        </Suspense>
      )}
    </>
  );
};
