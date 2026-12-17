import { expect } from 'chai';
import { DEFAULT_EXECUTOR_TYPE, KAOTO_EXECUTOR_TYPE_SETTING_ID } from '../../constants';
import { getContributedSettings } from '../utils/TestSetup';

/**
 * The code reads the executor type with DEFAULT_EXECUTOR_TYPE as fallback, and VS Code shows the default of the
 * package.json in the settings: when they differ, the settings show another executor than the one Kaoto uses.
 */
suite('Default executor type', () => {
	test('is the default of the executor type setting in the package.json', () => {
		const setting = getContributedSettings()[KAOTO_EXECUTOR_TYPE_SETTING_ID] as { default?: unknown };

		expect(setting.default).to.equal(DEFAULT_EXECUTOR_TYPE);
	});
});
