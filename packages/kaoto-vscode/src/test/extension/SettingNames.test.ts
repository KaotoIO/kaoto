import { expect } from 'chai';
import { getContributedSettings } from '../utils/TestSetup';

/**
 * VS Code splits setting names at the dots and stores the settings as a tree, so a setting cannot have another setting
 * under its name: one of the two always loses. VS Code ignored the default of `kaoto.executor.redHatMavenRepository.global`,
 * and once a user set it, `kaoto.executor.redHatMavenRepository` became `{ "global": true }` instead of the repository URL.
 */
suite('Setting names', () => {
	test('no Kaoto setting is nested under another Kaoto setting', () => {
		const settings = Object.keys(getContributedSettings());

		const nestedSettings = settings.flatMap((setting) =>
			settings.filter((other) => other.startsWith(`${setting}.`)).map((nested) => `${nested} is under ${setting}`),
		);

		expect(nestedSettings).to.deep.equal([]);
	});
});
