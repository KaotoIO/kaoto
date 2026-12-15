import { CatalogLibraryEntry } from '@kaoto/camel-catalog/types';

/**
 * The "Camel Quarkus 3.33.0.redhat-00011" entry of @kaoto/camel-catalog.
 * Its Quarkus platform (frameworkVersion) is a Red Hat build, published under com.redhat.quarkus.platform.
 */
export const RED_HAT_QUARKUS_CATALOG: CatalogLibraryEntry = {
	name: 'Camel Quarkus 3.33.0.redhat-00011',
	version: '3.33.0.redhat-00011',
	runtime: 'Quarkus',
	fileName: 'camel-quarkus/3.33.0.redhat-00011/index-f5de27ab.json',
	executorVersion: '4.18.4.redhat-00008',
	cliVersion: '4.22.2',
	camelCatalogVersion: '4.18.4.redhat-00007',
	runtimeProviderVersion: '3.33.0.redhat-00011',
	frameworkVersion: '3.33.4.redhat-00003',
};

/** The "Camel Quarkus 3.33.3" entry of @kaoto/camel-catalog. */
export const COMMUNITY_QUARKUS_CATALOG: CatalogLibraryEntry = {
	name: 'Camel Quarkus 3.33.3',
	version: '3.33.3',
	runtime: 'Quarkus',
	fileName: 'camel-quarkus/3.33.3/index-695287ee.json',
	executorVersion: '4.18.4',
	cliVersion: '4.22.2',
	camelCatalogVersion: '4.18.4',
	runtimeProviderVersion: '3.33.3',
	frameworkVersion: '3.33.4',
};

/** The Quarkus system properties that the Camel CLI must get for the Red Hat catalog, whatever the executor. */
export const RED_HAT_QUARKUS_SYSTEM_PROPERTIES = [
	'-Dcamel.jbang.quarkusVersion=3.33.4.redhat-00003',
	'-Dcamel.jbang.quarkusGroupId=com.redhat.quarkus.platform',
	'-Dcamel.jbang.quarkus.platform.url=https://registry.quarkus.redhat.com/client/platforms',
	'-Dcamel.jbang.quarkusExtensionRegistryBaseUri=https://registry.quarkus.redhat.com/',
];
