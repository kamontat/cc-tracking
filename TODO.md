# TODO

- Show how close browser storage is to full. Everything lives in `localStorage` under the
  `cc:` prefix, which browsers cap at about 5 MB per origin, and a full store only surfaces as
  a failed save. Settings' _Data summary_ (`/settings?panel=data`) shows the total used; add a
  bar of bytes used against that cap, split by kind (cards, purchases, card payments, statement
  dates, limit groups, purchase lists, locations, owners), so the reader sees which data grows
  and how close they are to the limit before a save fails.
