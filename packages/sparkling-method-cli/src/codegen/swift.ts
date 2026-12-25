// Copyright (c) 2025 TikTok Pte. Ltd.
// Licensed under the Apache License Version 2.0 that can be found in the
// LICENSE file in the root directory of this source tree.
import path from 'path';
import fs from 'fs-extra';
import Mustache from 'mustache';

import {
  DefaultValue,
  MethodDefinition,
  ModuleConfig,
  ObjectDefinition,
  PrimitiveKind,
  SwiftStructView,
  SwiftTemplateView,
  TypeSummary
} from './types';
import { ensureObjectDefinition } from './definition-parser';
import { toPascalCase } from './utils';

export function buildSwiftView(method: MethodDefinition, config: ModuleConfig): SwiftTemplateView {
  const methodPascal = toPascalCase(method.name);
  const requestObject = ensureObjectDefinition(method.request, `${methodPascal}Request`, method.interfaces);
  const responseObject = resultPayload(
    ensureObjectDefinition(method.response, `${methodPascal}Response`, method.interfaces),
    method.interfaces
  );
  const swiftContext: SwiftBuildContext = {
    methodPascal,
    interfaces: method.interfaces,
    extras: new Map()
  };

  const requestView = toSwiftStructView(requestObject, `SPK${methodPascal}MethodParamModel`, swiftContext, ['Param'], true);
  const responseView = toSwiftStructView(responseObject, `SPK${methodPascal}MethodResultModel`, swiftContext, ['Result']);

  return {
    moduleName: config.moduleName,
    methodName: method.name,
    methodClassName: `SPK${methodPascal}Method`,
    request: requestView,
    response: responseView,
    models: [...swiftContext.extras.values(), requestView, responseView]
  };
}

/**
 * The runtime adds `code` and `msg` and puts the native result under `data`, so the
 * result model of a `{ code, msg, data }` response only describes `data`.
 */
function resultPayload(
  response: ObjectDefinition,
  interfaces: Record<string, ObjectDefinition>
): ObjectDefinition {
  const names = response.fields.map((field) => field.name);
  if (!names.includes('code') || !names.includes('msg')) {
    return response;
  }
  const data = response.fields.find((field) => field.name === 'data');
  if (data?.type.kind === 'object') {
    return { ...response, fields: data.type.fields };
  }
  if (data?.type.kind === 'reference' && interfaces[data.type.name]) {
    return { ...response, fields: interfaces[data.type.name].fields };
  }
  return { ...response, fields: response.fields.filter((field) => field.name !== 'code' && field.name !== 'msg') };
}

interface SwiftBuildContext {
  methodPascal: string;
  interfaces: Record<string, ObjectDefinition>;
  extras: Map<string, SwiftStructView>;
}

function toSwiftStructView(
  definition: ObjectDefinition,
  className: string,
  context: SwiftBuildContext,
  path: string[],
  checkRequired = false
): SwiftStructView {
  const fields = definition.fields.map((field) => {
    const defaultValue = formatSwiftDefaultValue(field.defaultValue);
    const elementType = field.type.kind === 'array' ? field.type.elementType : undefined;
    const isModelArray = elementType !== undefined
      && (elementType.kind === 'object'
        || (elementType.kind === 'reference' && elementType.name in context.interfaces));
    return {
      name: field.name,
      type: resolveSwiftPropertyType(field.type, defaultValue !== undefined, context, [...path, field.name]),
      defaultValue,
      arrayModel: isModelArray ? resolveSwiftType(elementType, context, [...path, field.name]) : undefined
    };
  });
  // The runtime rejects a call when one of these is missing. Default values fill the others.
  const requiredKeys = checkRequired
    ? definition.fields.filter((field) => !field.optional && !field.defaultValue).map((field) => field.name)
    : [];
  return {
    structName: className,
    hasFields: fields.length > 0,
    fields,
    hasRequiredKeys: requiredKeys.length > 0,
    requiredKeys: requiredKeys.map((key) => JSON.stringify(key)).join(', ')
  };
}

/**
 * Type of an @objc model property. Objective-C has no optional numbers, and a class
 * needs an initial value for every non-optional property.
 */
function resolveSwiftPropertyType(
  type: TypeSummary,
  hasDefault: boolean,
  context: SwiftBuildContext,
  path: string[]
): string {
  const swiftType = resolveSwiftType(type, context, path);
  if (hasDefault) {
    return swiftType;
  }
  return swiftType === 'Double' || swiftType === 'Bool' ? 'NSNumber?' : `${swiftType}?`;
}

function resolveSwiftType(type: TypeSummary, context: SwiftBuildContext, path: string[]): string {
  switch (type.kind) {
    case 'primitive':
      return mapPrimitiveToSwift(type.name);
    case 'array':
      return `[${resolveSwiftType(type.elementType, context, path)}]`;
    case 'reference': {
      const definition = context.interfaces[type.name];
      if (definition) {
        const helper = ensureSwiftHelper(definition, context, [type.name]);
        return helper.structName;
      }
      return 'Any';
    }
    case 'object': {
      const inline: ObjectDefinition = {
        name: path.map((segment) => toPascalCase(segment)).join('') || undefined,
        fields: type.fields
      };
      const helper = ensureSwiftHelper(inline, context, path);
      return helper.structName;
    }
    default:
      return 'Any';
  }
}

function ensureSwiftHelper(definition: ObjectDefinition, context: SwiftBuildContext, path: string[]): SwiftStructView {
  const key = definition.name ?? path.join('.');
  const cached = context.extras.get(key);
  if (cached) {
    return cached;
  }
  const base = definition.name ? toPascalCase(definition.name) : path.map((segment) => toPascalCase(segment)).join('');
  const suffix = base || 'Anonymous';
  const className = `SPK${context.methodPascal}Method${suffix}Model`;
  const view = toSwiftStructView(definition, className, context, path);
  context.extras.set(key, view);
  return view;
}

function mapPrimitiveToSwift(kind: PrimitiveKind): string {
  switch (kind) {
    case 'string':
      return 'String';
    case 'number':
      return 'Double';
    case 'boolean':
      return 'Bool';
    case 'object':
      return '[String: Any]';
    default:
      return 'Any';
  }
}

function formatSwiftDefaultValue(value: DefaultValue | undefined): string | undefined {
  if (!value) {
    return undefined;
  }
  switch (value.kind) {
    case 'boolean':
      return value.value ? 'true' : 'false';
    case 'number':
      return `${value.value}`;
    case 'string':
      return JSON.stringify(value.value);
    default:
      return undefined;
  }
}

export async function writeSwiftFile(
  root: string,
  config: ModuleConfig,
  method: MethodDefinition,
  view: SwiftTemplateView,
  template: string
): Promise<void> {
  const moduleDir = toPascalCase(config.moduleName);
  const methodDir = toPascalCase(method.name);
  const swiftDir = path.join(root, 'ios', 'Source', 'Core', moduleDir, methodDir);
  await fs.ensureDir(swiftDir);
  const filePath = path.join(swiftDir, `${methodDir}IDL.swift`);
  const rendered = Mustache.render(template, view);
  await fs.writeFile(filePath, rendered, 'utf8');
}
