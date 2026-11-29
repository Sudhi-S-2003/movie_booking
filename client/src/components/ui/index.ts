/*
 * Design system. Every page builds from these primitives so typography,
 * spacing, colours and radii stay consistent and follow the portal theme
 * (tokens in index.css, overridden per reseller by features/theme).
 *
 *   layout    PageHeader, PageContainer, Panel, StatCard, Grid, DataTable, Pager
 *   actions   Button, buttonClass
 *   forms     Field, FieldGroup, Input, Textarea, Select, fieldClass
 *   inputs    SearchInput, SegmentedControl, Tabs, Switch, ListOption
 *   overlay   Modal, Drawer, IconButton
 *   feedback  Badge, Spinner, Skeleton, EmptyState, QueryState, Notice, Avatar
 *   dropdown  Dropdown (themed select), Menu (action menu)
 *   notify    Toaster, ConfirmHost (+ toast() in utils/toast, confirmDialog() in utils/confirm)
 *
 * Type scale: page title 1.75rem · section title base/semibold · body sm ·
 * label sm/medium · helper xs. Sentence case everywhere.
 */
export * from './layout.js';
export * from './actions.js';
export * from './forms.js';
export * from './inputs.js';
export * from './overlay.js';
export * from './feedback.js';
export * from './dropdown.js';
export * from './notify.js';
