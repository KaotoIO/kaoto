import { IField } from '../../models/datamapper/document';
import { CopyOfSelector, FieldItem, IfItem, MappingParentType } from '../../models/datamapper/mapping';
import {
  AddMappingNodeData,
  CopyOfFieldNodeData,
  FieldItemNodeData,
  MappingNodeData,
  NodeData,
} from '../../models/datamapper/visualization';
import { MappingService } from '../../services/mapping/mapping.service';

/**
 * One label per target row, so row order can be asserted as a list: a field row by its title, an "Add" row as
 * `+<title>`, a standalone copy-of as `copy(<select>)`, and any other instruction row by its title.
 * @param nodes - the rows to label
 */
export const rowLabels = (nodes: NodeData[]): string[] =>
  nodes.map((node) => {
    if (node instanceof AddMappingNodeData) return `+${node.title}`;
    if (node instanceof FieldItemNodeData || node instanceof CopyOfFieldNodeData) return node.title;
    if (node instanceof MappingNodeData && node.mapping instanceof CopyOfSelector) {
      return `copy(${node.mapping.expression})`;
    }
    return node.title;
  });

/**
 * The row titled `title` among `rows`; fails the test when there is none.
 * @param rows - the rows to search
 * @param title - the row title
 */
export const findRow = (rows: NodeData[], title: string): NodeData => {
  const row = rows.find((node) => node.title === title);
  if (!row) throw new Error(`no row titled ${title}`);
  return row;
};

/**
 * Appends a `xsl:copy-of` with `expression` to `parent`.
 * @param parent - the item or tree the copy-of is added to
 * @param expression - its `select`
 */
export const appendCopyOf = (parent: MappingParentType, expression: string): CopyOfSelector => {
  const copyOf = new CopyOfSelector(parent);
  copyOf.expression = expression;
  parent.children.push(copyOf);
  return copyOf;
};

/**
 * Appends a field item for `field` to `parent`.
 * @param parent - the item or tree the field item is added to
 * @param field - the target field it writes
 */
export const appendFieldItem = (parent: MappingParentType, field: IField): FieldItem => {
  const fieldItem = new FieldItem(parent, field);
  parent.children.push(fieldItem);
  return fieldItem;
};

/**
 * Appends an `xsl:if` with the test `true()` to `parent`, so it is never a see-through guard.
 * @param parent - the item or tree the `if` is added to
 */
export const appendIf = (parent: MappingParentType): IfItem => {
  const ifItem = new IfItem(parent);
  ifItem.expression = 'true()';
  parent.children.push(ifItem);
  return ifItem;
};

/**
 * Appends a field item for `field` to `parent`, holding a `xsl:value-of` with `expression`.
 * @param parent - the item or tree the field item is added to
 * @param field - the target field it writes
 * @param expression - the `select` of its value-of
 */
export const mapField = (parent: MappingParentType, field: IField, expression: string) => {
  const fieldItem = MappingService.createFieldItem(parent, field);
  const selector = MappingService.createValueOfSelector(fieldItem);
  selector.expression = expression;
  fieldItem.children.push(selector);
  return { fieldItem, selector };
};

/**
 * Appends an `xsl:if` with the test `test` to `parent`, holding a field item for `field` that is mapped from
 * `expression`, the shape of an optional guard.
 * @param parent - the item or tree the `if` is added to
 * @param field - the target field the guarded field item writes
 * @param test - the `test` of the `if`
 * @param expression - the `select` of the value-of; the guard's test by default
 */
export const addGuard = (parent: MappingParentType, field: IField, test: string, expression = test) => {
  const guard = new IfItem(parent);
  guard.expression = test;
  parent.children.push(guard);
  return { guard, ...mapField(guard, field, expression) };
};
