# 0018. The name is Vento Living

**Status:** Accepted by the owner  
**Date:** 1 January 2027

## Why this came up

We called the product "Vento Estates" in code and "Vento" on screen. Other Vento products exist, and "Vento" alone is already taken on Apple's store in Nigeria.

## Decision

The product is **Vento Living** everywhere, in public and in code. "Vento" alone appears only inside the logo. The look is shared with Vento Real Estate and written down in [brand](../brand.md).

Two values differed from Vento Real Estate. The owner chose ours:

- The sign-in background in dark mode is `#0B0E1F`, the same as the sidebar.
- Money shows kobo only when it isn't zero: ₦25,000.

## What follows from it

- The repository and the code packages are now `vento-living`.
- Database roles and names, cookies and the local Docker project keep their old names. Nobody sees them, and changing them would cut off existing databases and sessions.
- The name still has to be checked in both app stores, as a web address and as a trademark in Nigeria. See [open questions](../open-questions.md).

## What we turned down

- **"Vento" alone:** already taken, and unclear beside our other products.
- **"Vento Estates":** replaced by the owner.
