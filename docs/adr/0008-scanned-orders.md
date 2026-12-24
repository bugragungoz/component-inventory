# 0008. Scanned orders are read with the text recognition of Windows

- Status: accepted
- Date: 2026-12-24

## Context

A scanned order is a PDF of pictures. pdf.js finds no text in it, so the app refused it. Owners decided
against features that need a service on the internet, and an order holds an address.

## Decision

The interface draws each page to a picture and sends it to the Rust command `recognize_text`, which asks
`Windows.Media.Ocr`. That part of Windows works without a network and knows the languages installed on the
computer. The words and their places then go through the same reader as a printed order
(`src/features/import/pdfLayout.ts`).

Nothing recognized counts as certain: every line is marked for a look, and the review says that lines may
be missing.

## Consequences

- No new download, no model file, no network. Linux and a Windows without text recognition keep the old
  message.
- On 50 invented orders 578 of 630 counts were right (92 %), with 19 lines too many. 0 and O or 1 and I
  are mixed up in part codes. Bundling another engine would add tens of megabytes; it was not tried.
