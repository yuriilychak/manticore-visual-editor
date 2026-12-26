# Contributing

## Desktop file and folder names

Use kebab-case for source files and folders under `apps/desktop/src`, including components, hooks, helpers, and tests. For example, put the `TitleBar` component in `title-bar/title-bar.tsx` and the `useWindowControls` hook in `title-bar/use-window-controls.ts`.

Keep React component names in PascalCase and hook names in camelCase. Preserve Jest's `__tests__`, `__mocks__`, and `__snapshots__` directories and leave generated asset names unchanged.

## TypeScript conventions

Use `UPPER_SNAKE_CASE` for module-level constants. This applies to values declared outside React components or functions that do not change after module initialization. Keep component props, local variables, functions, and exported types in their usual `camelCase` or `PascalCase` forms.

Use ECMAScript `#private` fields and methods for class implementation details. Expose state required by subclasses through protected getters rather than TypeScript `private` members.

Use a bare `return;` when a function exits without a value; do not write `return undefined;`.

## Import order

Separate import groups with blank lines. Order them as follows:

1. Non-UI external packages, alphabetically (for example, `i18next`, `react`).
2. UI-library packages, alphabetically (currently `@mui/*`).
3. Local modules, ordered by relative-path depth from deepest to nearest; order paths at the same depth alphabetically. For example, `../../../some-file` comes before `../some-file`.

Import component dependencies through their folder `index.ts` public API. Tests must import the exact source file under test rather than a barrel. Do not export internal hooks, types, constants, or helpers from a component folder's `index.ts`.

Run `npm run lint` before submitting changes. Use `npm run format` to apply the shared Prettier formatting rules.

## React components

Declare components as typed constants to keep component headers compact: `const Component: FC<Props> = ({ prop }) => ...`. Do not use function declarations for React components.

Name boolean state values with an `is` prefix, but omit that prefix from their setters: `const [isEnabled, setEnabled] = useState(false)`.

Each component file must define exactly one React component and default-export that component only. Keep bootstrap code, hooks, types, constants, and component-specific helpers in separate files as appropriate. In a folder `index.ts`, expose public components as named aliases—for example, `export { default as Component } from './Component'`.

When a component is used only by its parent component, locate that component's folder inside the parent component's folder.

Do not create inline functions in JSX props. Declare the callback as a named constant before the `return` statement, using `useCallback` when the callback is passed to a memoized component or hook dependency.

Pass data to custom hooks as individual arguments, rather than as a props object.

## Tests

Place tests in a `__tests__` folder at the same directory level as the file under test. Test filenames must match the source filename with a `.test` suffix, such as `app-shell.test.tsx` for `app-shell.tsx`.

For required elements, call Testing Library's `getBy*` query directly; it already fails when the element is absent. Reserve assertions for values or behavior, and use `queryBy*` with an assertion when absence is expected.
