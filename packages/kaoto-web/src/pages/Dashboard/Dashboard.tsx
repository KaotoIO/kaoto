import { Heading } from '@carbon/react';

import { Footer } from '../../components/Footer/Footer';
import { PageLayout } from '../../layouts/PageLayout';
// The styles are imported into index.scss by default.
// Do the same unless you have a good reason not to.

const Dashboard = () => {
  return (
    <PageLayout className="cs--dashboard">
      <PageLayout.Header>
        <Heading>Dashboard</Heading>
      </PageLayout.Header>

      <Footer />
    </PageLayout>
  );
};

export default Dashboard;
