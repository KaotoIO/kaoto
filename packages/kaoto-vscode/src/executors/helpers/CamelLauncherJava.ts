import { JavaVersionChecker } from '../../utils/JavaVersionChecker';

/** Camel 4 needs Java 17 */
export const MIN_JAVA_VERSION_FOR_CAMEL_LAUNCHER = 17;

/**
 * Finds the Java to run the Camel Launcher on, the way the Camel Language Server finds its Java: the Java of JAVA_HOME,
 * else java on the PATH, when it is Java 17 or later.
 * @returns the java executable, or undefined when neither is Java 17 or later
 */
export async function findCamelLauncherJava(): Promise<string | undefined> {
	const lookup = await JavaVersionChecker.findJava(MIN_JAVA_VERSION_FOR_CAMEL_LAUNCHER);
	return lookup.status === 'found' ? lookup.executable : undefined;
}
