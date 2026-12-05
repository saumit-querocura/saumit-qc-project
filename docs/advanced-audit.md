# Advanced audit reporting

Business and Enterprise workspace admins can open **Settings → Team security → Advanced audit report**. The basic Audit log remains available as before. The advanced report shows security changes already recorded by the workspace, with a UTC date range, actor display name or ID, and action filters. It orders events from newest to oldest in 50-record pages. Applying filters again refreshes the upper bound for the report. An older page or CSV download keeps the same upper bound so events that arrive during review don't move items between pages. Records may disappear if the existing audit retention cleanup runs.

**Download matching CSV** exports all matching pages from the current workspace, not just the page displayed, up to 10,000 events per request. Use a narrower date range if a result is larger. The download happens in the administrator's browser after their explicit action. Exports record a new security event, without storing the download's contents or filter text.

Report output is deliberately limited to event ID, UTC time, actor ID and display name, and a reviewed action type. It never reads or outputs raw event details, event subject names, IP addresses, workspace secrets, private messages or notebook contents. The CSV escapes values and neutralizes formula-like actor names. This feature does not expand audit collection or promise new retention. Account names are visible because this is an admin-only workspace audit tool.

Both read and export routes enforce Business or Enterprise and workspace admin permissions on the server. Search requests can use `from`, `to`, `actor` and `action`; a search result's `through` and `next_before` are the paging markers. The export endpoint uses the same filters and `through`, without a page cursor.
