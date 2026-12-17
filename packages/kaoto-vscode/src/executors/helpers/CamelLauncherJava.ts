import * as path from 'path'; // NOSONAR
import { JavaVersionChecker } from '../../utils/JavaVersionChecker';
import { findExecutableOnPath } from '../../utils/Path';

/** Camel 4 needs Java 17 */
export const MIN_JAVA_VERSION_FOR_CAMEL_LAUNCHER = 17;

/**
 * Finds the Java to run the Camel Launcher on, the way the Camel Language Server finds its Java: the Java of JAVA_HOME,
 * else java on the PATH, when it is Java 17 or later.
 *
 * The java on the PATH comes back by its path. The launcher runs in tasks, whose shell can find another java: on macOS,
 * the login shell of the tasks puts /usr/bin first, whose java is only a stub when no JDK is installed in
 * /Library/Java/JavaVirtualMachines. Windows keeps `java`: its task shells put no other java first, and its PATH lookup
 * has rules of its own, such as the current folder first and the `.exe` extension.
 * @param searchPath the PATH on which the lookup ran `java`
 * @returns the java executable, or undefined when neither is Java 17 or later
 */
export async function findCamelLauncherJava(searchPath = process.env['PATH'], platform = process.platform): Promise<string | undefined> {
	const lookup = await JavaVersionChecker.findJava(MIN_JAVA_VERSION_FOR_CAMEL_LAUNCHER);
	if (lookup.status !== 'found') {
		return undefined;
	}
	if (platform === 'win32' || path.isAbsolute(lookup.executable)) {
		return lookup.executable;
	}
	return findExecutableOnPath(lookup.executable, searchPath) ?? lookup.executable;
}
