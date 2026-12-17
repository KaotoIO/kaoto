import type { ExecutorType } from '../executors/types/ExecutorTypes';

export const KAOTO_EXECUTOR_TYPE_SETTING_ID = 'kaoto.executor.type';

/** The executor that Kaoto uses when the user did not set one; the same as the default of the setting in the package.json */
export const DEFAULT_EXECUTOR_TYPE: ExecutorType = 'camel-launcher';

export const KAOTO_EXECUTOR_RUN_ARGUMENTS_SETTING_ID = 'kaoto.executor.runArguments';

export const KAOTO_EXECUTOR_RUN_SOURCE_DIR_ARGUMENTS_SETTING_ID = 'kaoto.executor.runFolderOrWorkspaceArguments';

export const KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_SETTING_ID = 'kaoto.executor.redHatMavenRepository';

export const KAOTO_EXECUTOR_RED_HAT_MAVEN_REPOSITORY_GLOBAL_SETTING_ID = 'kaoto.executor.redHatMavenRepositoryGlobal';

export const KAOTO_EXECUTOR_KUBERNETES_RUN_ARGUMENTS_SETTING_ID = 'kaoto.executor.kubernetesRunArguments';

export const KAOTO_EXECUTOR_EXPORT_ARGUMENTS_SETTING_ID = 'kaoto.maven.executor.exportProjectArguments';

export const KAOTO_EXECUTOR_INFRA_ARGUMENTS_SETTING_ID = 'kaoto.executor.infraArguments';

export const KAOTO_RUNTIME_CATALOG_NAME_SETTING_ID = 'kaoto.runtimeCatalogName';

export const KAOTO_TESTING_CATALOG_NAME_SETTING_ID = 'kaoto.testingCatalogName';
