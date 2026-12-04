/*
 * Copyright (C) 2025 Red Hat, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *         http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * Creates an element belonging to the same namespace as the document's root.
 *
 * `Document.createElement` puts the element in no namespace at all. Under a root that declares a
 * default namespace — `<camel xmlns="http://camel.apache.org/schema/spring">` — serializing such a
 * child means cancelling that declaration on it, and WebKit does exactly that, writing
 * `xmlns=""` on every element. Camel then reads those elements as belonging to no namespace and
 * the route no longer loads. Chromium leaves the children alone and hides the problem.
 *
 * Creating each element in the root's namespace keeps the serialized output the same in every
 * engine, and makes it say what it means: these elements are Camel elements.
 */
export const createXmlElement = (doc: Document, name: string): Element =>
  doc.createElementNS(doc.documentElement?.namespaceURI ?? null, name);
