# TODO — Task pane app access

Explore a typed `getTaskpaneApp()` accessor so components can access the app without passing it through every constructor.

- Register the app before constructing components. Each component captures its app reference during construction for use in handlers and subscriptions.
- Let child components perform backend actions and publish content state directly. Remove page forwarding methods such as `ChatPage.restoreToPoint()` when the child can own the action.
- Keep parent-owned UI coordination through parent and child `updateUIState` events.
- Provide a test override for the accessor. Verify that concurrent test panes, asynchronous snapshot updates, and children created later all resolve the correct app.
- Resolve mocking support in the current Vite test runner. The initial attempt to override the exported getter with `node:test`'s `mock.method` failed with `ERR_INVALID_ARG_VALUE` during test setup.
- Add regression coverage for multiple app instances, then run unit tests, lint, and the production build.

The initial implementation was backed out. Components currently receive the app through constructors.
