# UI checklist

- [ ] Hover over each link and enabled button. The cursor changes to the
      pointing hand used for hyperlinks (`cursor: pointer`).
- [ ] Confirm each link and enabled button also changes appearance on hover.
      A cursor change alone is easy to miss.
- [ ] Trigger each element's state changes in both directions. Transitions
      animate smoothly and respect the user's reduced motion preference.

## Page loading

- [ ] Delay a live response and test both a direct page load and in-app
      navigation through mock ingress. Confirm the heading, navigation, and
      available content appear while the slow section shows a loading state.
- [ ] Release the response and confirm the content replaces its placeholder.
      Repeat with a failed response and verify the rest of the page stays
      usable. Keep previously loaded content visible during refreshes.
