# Chart checklist

- [ ] Keep day controls usable while points load or refresh, including on
      cached previews. Derive arrow availability from the selected date and
      known forecast bounds. Keep the controls in place during loading.
- [ ] Update the date on each tap. Show cached points for that date or a
      loading placeholder. Never label the previous day's points with the
      new date.
- [ ] Preserve the selection when live data replaces a preview. Cancel or
      ignore superseded requests, including their errors. On failure, keep
      the displayed date and data consistent and allow another attempt.
- [ ] Use Home Assistant's time zone for calendar days and the actual time
      between local midnights for the current time marker. Check daylight
      saving changes and hide the marker outside today.
- [ ] Keep the chart series and units accessible without relying on color.
      Check that labels leave pointer and keyboard access to the plot intact.
- [ ] Test with delayed responses through mock ingress. Tap Next twice,
      reverse direction before the response arrives, and check both ends
      of the range. Repeat with an empty cache and a warm cache.
