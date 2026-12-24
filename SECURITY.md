# Security

Please report a weakness in private, not as an issue: on GitHub open the **Security** tab of this
repository and choose **Report a vulnerability**. Say what an attacker needs, what they reach and how
to repeat it. Do not send a real inventory or a real shop page.

Only the newest release gets fixes.

What the app trusts and what it does not:

- It has no server and no telemetry. The inventory is one file on the computer, and a copy in a Google
  Drive folder when the owner chooses one.
- Files that are imported (Excel, CSV, PDF, schematics), links that open the app and texts from the
  browser extension are not trusted. A way to write to the inventory without the review screen, to run
  code or to read other files with one of them is a weakness.
- The extension reads an order page only when the owner presses its button, and never cookies,
  passwords or forms.
