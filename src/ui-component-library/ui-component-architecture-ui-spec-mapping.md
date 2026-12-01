# Mapping ai-coding-toolkit UI specs to UI Component Architecture

Use these mappings to implement a toolkit UI spec with [UI Component Architecture](./ui-component-architecture.md). The toolkit provides the [schema](../../ai-coding-toolkit/common/ui-spec/ui-spec.schema.json) and an [example spec](../../ai-coding-toolkit/common/ui-spec/ui-root.example.ui.dsl).

- **Pages and navigation.** Implement each page as a page class. Register it with the page manager under its spec name and pass that same name to `app.navigate(pageName)` when a handler navigates to it.
- **Layout and controls.** Implement containers and standard elements in the page’s HTML template. A `custom` element can compose several component classes.
- **Shared content.** Create a `ContentState<T>` instance for each `content_state` variable using its declared initial value. Pass the named instances to `createApp`. For example, handlers write `authenticated_provider` through `app.contentState.authenticatedProvider.set(value)`.
- **Rendering.** For each content state variable referenced by a leaf element’s `content` or `derived_content`, the component that owns the element’s DOM calls `subscribe` on the corresponding `ContentState<T>` instance in `app.contentState`. When any subscribed value changes, the listener renders the element using the literals and current state values in declaration order. For `content`, it displays those inputs directly. For `derived_content`, it passes them to the element’s stateless rendering function.
- **Actions.** Bind `on_click` to the element’s DOM click handler. Read input from the corresponding control, call the specified methods on the backend object supplied to `createApp`, and translate content assignments into store writes in the order given by the action.
