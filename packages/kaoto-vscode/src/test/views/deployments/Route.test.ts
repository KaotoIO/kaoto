/**
 * Copyright 2026 Red Hat, Inc. and/or its affiliates.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *        http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import { assert } from 'chai';
import { Route } from '../../../views/deployments/Route';

suite('Route', function () {
	suite('associated file', function () {
		test('is the file of a file: source', function () {
			const route = new Route('route-1', 'file:/work/hello.camel.yaml:5');

			assert.strictEqual(route.associatedFile, '/work/hello.camel.yaml');
		});

		test('is the name of the file that a route of a camel run --runtime=camel-main project was copied from', function () {
			const route = new Route(
				'route-1',
				'nested:/work/.camel-jbang-run/1796772226785/target/CamelJBang-1.0-SNAPSHOT.jar/!BOOT-INF/classes/!/camel/hello.camel.yaml:5',
			);

			assert.strictEqual(route.associatedFile, 'hello.camel.yaml');
		});

		test('is the source itself for a source of another kind', function () {
			for (const source of [
				'nested:/work/app.jar/!BOOT-INF/classes/!/camel/hello.camel.yaml:5',
				'nested:/work/.camel-jbang-run/1796772226785/target/app.jar/!/camel/hello.camel.yaml:5',
			]) {
				assert.strictEqual(new Route('route-1', source).associatedFile, source);
			}
		});
	});
});
