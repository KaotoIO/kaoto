import * as fs from 'fs'; // NOSONAR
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

/**
 * Finds the JAVA_HOME to give the tasks of the Camel Launcher, so that the Java programs that the Camel CLI starts in them
 * run on the Java of the launcher as well, such as the Maven wrapper of a Spring Boot or Quarkus run. The wrapper takes the
 * Java of JAVA_HOME. Without one, it takes the folder above that of javac on the PATH of the task shell, which on macOS can
 * be the stub of /usr/bin (see findCamelLauncherJava); on macOS it first asks /usr/libexec/java_home, which knows only the
 * JDKs in /Library/Java/JavaVirtualMachines.
 *
 * That is the folder above the bin folder of the Java, after its links, when it is a JDK: it has a release file and a
 * javac. A JRE has a release file too, but Maven cannot compile on it, while without JAVA_HOME the wrapper takes the JDK of
 * javac on the PATH. The shim of a version manager, such as asdf or jenv, is in no JDK folder, and neither is the stub of
 * /usr/bin: /usr has a javac stub, but no release file.
 * @param javaExecutable the Java that runs the launcher, from findCamelLauncherJava
 * @returns the JDK folder of that Java; undefined when the tasks keep the environment of VS Code: for the Java of
 * JAVA_HOME, for `java`, which runs the launcher when there is no Java 17 or later, on Windows, whose task shells keep the
 * PATH of VS Code, and for a Java in no JDK folder
 */
export function findCamelLauncherJavaHome(javaExecutable: string, javaHome = process.env['JAVA_HOME'], platform = process.platform): string | undefined {
	if (platform === 'win32' || !path.isAbsolute(javaExecutable)) {
		return undefined;
	}
	if (javaHome && JavaVersionChecker.getJavaHomeExecutable(javaHome, platform) === javaExecutable) {
		return undefined;
	}
	try {
		const home = path.dirname(path.dirname(fs.realpathSync(javaExecutable)));
		const isJdk = fs.existsSync(path.join(home, 'release')) && fs.existsSync(path.join(home, 'bin', 'javac'));
		return isJdk ? home : undefined;
	} catch {
		return undefined; // no such Java
	}
}
