# General coding standards

## UI-UNITS-001 · Show units with numeric values

Every user-facing number that represents a measurement or quantity must have
an explicit unit. Show it next to the value or in a label that clearly applies
to the value, such as a table column heading or chart axis label.

Use the unit that matches the displayed value, for example `2.4 kW` for power,
`2.4 kWh` for energy, `65%` for a percentage, and `3 devices` for a count.
Use the same unit for zero values. Identifiers, version numbers, and ordinal
labels follow their own formats.

During review, check numeric values in changed screens, including tables,
charts, tooltips, and accessible labels. When a value is shown on its own,
its unit must travel with it.
