/**
 * React 19 ambient `JSX` namespace shim.
 *
 * In `@types/react@18` the `JSX` namespace was declared globally, so
 * component return types could be written as `JSX.Element` without
 * importing anything.  `@types/react@19` removed the global and moved
 * the namespace to `React.JSX` to align with the React 19 spec.
 *
 * The codebase has ~25 components that use the global `JSX.Element`
 * return-type form.  Rather than edit every file, this ambient
 * declaration restores the global `JSX` namespace by re-exporting the
 * `React.JSX` types.  Effectively a polyfill for the type system.
 *
 * Removing this shim is a follow-up task (mechanical `JSX.Element` →
 * `React.JSX.Element` rewrite, then delete this file).
 */

import type * as React from 'react';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    type Element = React.JSX.Element;
    type ElementClass = React.JSX.ElementClass;
    type ElementAttributesProperty = React.JSX.ElementAttributesProperty;
    type ElementChildrenAttribute = React.JSX.ElementChildrenAttribute;
    type LibraryManagedAttributes<C, P> = React.JSX.LibraryManagedAttributes<C, P>;
    type IntrinsicAttributes = React.JSX.IntrinsicAttributes;
    type IntrinsicClassAttributes<T> = React.JSX.IntrinsicClassAttributes<T>;
    type IntrinsicElements = React.JSX.IntrinsicElements;
  }
}

export {};
