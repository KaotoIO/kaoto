import { ShellQuotedString } from 'vscode';
import { CatalogLibraryEntry } from '@kaoto/camel-catalog/types';
import { CamelCommandBuilder } from '../builders/CamelCommandBuilder';
import { RuntimeType } from '../types/ExecutorTypes';
import { KaotoCatalogService } from '../../services/KaotoCatalogService';
import { isRedHatBuild } from '../../utils/Version';

/**
 * The `-Dcamel.jbang.*` Java system properties that select the Quarkus platform or the Spring Boot versions of the
 * catalog. The Camel CLI reads them from the system properties of its JVM, so JBang and the Camel Launcher take the
 * same ones: JBang passes them to the JVM it starts, the Camel Launcher needs them before `-jar`.
 *
 * Without them the Camel CLI looks up the Quarkus platform in the community Quarkus registry. For a Red Hat catalog it
 * then asks for a Red Hat platform BOM with a community version, which does not exist.
 *
 * The values use ShellQuoting.Strong to prevent:
 * - PowerShell: interpreting dots as property access (e.g., -Dcamel.jbang → -Dcamel + .jbang)
 * - bash: potential issues with special chars in URLs (registry URIs)
 */
export function getRuntimeSystemProperties(catalogService: KaotoCatalogService, catalog: CatalogLibraryEntry | undefined): ShellQuotedString[] {
	if (!catalog) {
		return [];
	}

	const runtime = catalogService.getRuntimeForCLI(catalog);
	// For a Quarkus catalog, the JBang version is the Quarkus platform version of the catalog
	const version = catalogService.getCamelVersionForCLI(catalog, 'jbang');

	if (!version) {
		return [];
	}

	const sq = CamelCommandBuilder.strongQuote;
	const properties: ShellQuotedString[] = [];

	if (runtime === RuntimeType.QUARKUS) {
		properties.push(sq(`-Dcamel.jbang.quarkusVersion=${version}`));

		if (isRedHatBuild(version)) {
			properties.push(
				sq('-Dcamel.jbang.quarkusGroupId=com.redhat.quarkus.platform'),
				sq('-Dcamel.jbang.quarkus.platform.url=https://registry.quarkus.redhat.com/client/platforms'),
				sq('-Dcamel.jbang.quarkusExtensionRegistryBaseUri=https://registry.quarkus.redhat.com/'),
			);
		}
	} else if (runtime === RuntimeType.SPRING_BOOT) {
		properties.push(
			sq(`-Dcamel.jbang.camelSpringBootVersion=${catalogService.getCamelSpringBootVersionForCLI(catalog)}`),
			sq(`-Dcamel.jbang.springBootVersion=${catalog.frameworkVersion}`),
		);
	}

	return properties;
}
