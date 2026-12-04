# UI Component Architecture Implementation Guide

Strongly prefer a child class that implements `Component` for each cohesive subsection of a page. A subsection is a group of elements a user experiences as one part of the interface, such as a signed-in header, account menu, or chat composer. Simple layout wrappers and static labels can stay in the template of the page or component that owns them. See the [Component interface](./component.ts).

## Choosing a component boundary

- When several pages use the same subsection, share its component class. Each page constructs its own instance. A helper that inserts the same HTML on several pages is a good candidate to turn into a component, especially when it also binds handlers or subscribes to content.
- By default, each parent component creates and owns its own instance of each child component it uses. Different parents can reuse the same child component class.
- Never share a child component instance between parents to share state. When parents need the same state, each parent subscribes to the same content state variables in `app.contentState` and uses those values to update its own children.
- Share a child component instance between parent components only when separate instances would cause a significant, concrete performance problem. An agent using this exception must identify the child and its parents in its final response and explain the performance cost that sharing avoids.
- A subsection used on a single page can also warrant a component. Look for controls that work together, such as a composer that owns the draft, handles input, and submits the message.
- Let the parent handle placement and construction. Let the child own its DOM, event handlers, and subscriptions. Keep a reference to the child when the parent needs to call it after construction.

## Coordinating parents, children, and siblings

Use the common parent component to coordinate UI control state across its children.

- Store coordination state in private fields on the parent. The parent owns updates to those fields.
- Pass a reference to the parent component to each child that needs coordination. The child calls the parent's typed `updateUIState(event)` method with the requested transition and any information needed to coordinate it.
- Give each child its own typed `updateUIState(event)` method for transitions the parent needs to request. The child owns the corresponding changes to its DOM and local state.
- Route sibling coordination through the parent. The parent handles a child's event, updates its coordination state, and calls the affected children's `updateUIState(event)` methods. Children notify the parent of local transitions that affect this coordination.

For application content shared across parent components, each parent subscribes to the same content state variables in `app.contentState`, as described above.

## Mounting a child component

The parent creates a mount element for each child instance using `mount.ownerDocument.createElement()`, passes that element as the first constructor argument, and inserts it at the desired position. Choose the element to fit the parent’s markup. For example, `RevisionsPage` creates an `<li>` for each `RevisionRow` in its ordered list. Each row creates a `<section>` for its confirmation card. [RevisionsPage](../frontend/taskpane/revisions/revisions-page.ts) · [RevisionRow](../frontend/taskpane/revisions/revision-row.ts)

```ts
const confirmationMount = mount.ownerDocument.createElement("section");
new RevisionConfirmation(confirmationMount, undo, points, index, app, onRestoreComplete);
mount.append(confirmationMount);
```

The child stores the supplied element and returns it from `getMount()`. Its HTML template contains the mount’s contents. The constructor renders those contents directly into the mount, applies root classes and attributes to the mount itself, and queries its descendants to bind controls. [RevisionConfirmation](../frontend/taskpane/revisions/revision-confirmation.ts)

## Implementing a shared subsection

Keep the component class, template, and styles together. Implement `getMount()` to return the subsection’s root element. When the component handles local UI transitions, declare its event type with `Component<UpdateEvent>` and implement `updateUIState(event)`. A component that only renders content or navigates can implement `Component` with just `getMount()`. Subscribe directly to the app content state the component displays. A retained page constructs its child once, so that subscription continues to update the child between visits. See [UI Component Architecture](./ui-component-architecture.md).

For example, Chat and Revisions each construct a `SignedInHeader` with their own page identity. Each instance owns its tab strip and creates its own account menu. The selected tab is specific to the page, while both revision badges read the same chat snapshot. The header’s click handler calls `app.navigate()` directly. See [SignedInHeader](../frontend/taskpane/signed-in-header/signed-in-header.ts).
