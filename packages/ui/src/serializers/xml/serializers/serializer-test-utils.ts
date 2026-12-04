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

import { XMLParser } from 'fast-xml-parser';

import { XmlFormatter } from '../utils/xml-formatter';

export const normalizeXml = (xml: string) =>
  xml
    .replace(/\r\n/g, '\n') // Normalize line endings
    .replace(/>\s+</g, '><')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Parsing an empty string yields a parser-error document, whose root sits in Mozilla's error
 * namespace and lends it to every element created from the document. The default below is a
 * well-formed document in no namespace, which is what a serializer under test expects to be given.
 */
export const getDocument = (xmlString = '<root/>') => {
  const parser = new DOMParser();
  return parser.parseFromString(xmlString, 'text/xml');
};

export const testSerializer = (expectedXML: string, result: Element) => {
  const xmlSerializer: XMLSerializer = new XMLSerializer();
  const resultString = XmlFormatter.formatXml(xmlSerializer.serializeToString(result));
  const expected = XmlFormatter.formatXml(expectedXML);
  expect(result).toBeDefined();
  expect(XmlFormatter.formatXml(normalizeXml(resultString))).toEqual(XmlFormatter.formatXml(normalizeXml(expected)));
};
export const testSerializerWithObjectComparison = (expectedXML: string, result: Element) => {
  const xmlSerializer: XMLSerializer = new XMLSerializer();
  const xmlParser = new XMLParser();
  const expected = xmlParser.parse(expectedXML);
  const resultObj = xmlParser.parse(xmlSerializer.serializeToString(result));
  expect(resultObj).toBeDefined();
  expect(resultObj).toEqual(expected);
};
