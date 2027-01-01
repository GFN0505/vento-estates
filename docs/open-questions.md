# Open questions

Nothing here is settled. Research was done on 1 January 2027, partly from secondary sources because some official pages could not be read. None of this is legal advice.

## For a Nigerian lawyer

| Question                                                                                                   | What we found                                                                                                                                                                                                                                                                                                                                                                                                                        | Blocks     |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------- |
| Can an estate recharge residents for grid and generator power, and under what licence, in each state?      | Lagos has its own regulator and [requires a licence or permit](https://ao2law.com/operating-in-the-lagos-electricity-market-a-guide-to-licensing-requirements-under-the-lagos-state-electricity-law-2024/) to generate, distribute or supply. Federal captive permits [don't allow sales to others](https://leadership.ng/nerc-grants-3-captive-power-permits-for-14-12mw-bua-cement-gets-12mw/). We found no clear rule on estates. | 5a, 5b     |
| Does Estate balance need Central Bank approval?                                                            | The [2010 stored-value card rules](https://cbn.gov.ng/OUT/2010/CIRCULARS/BOD/GUIDELINES%20ON%20STORED%20VALUE%20PREPAID%20CARD%20ISSUANCE%20AND%20OPERATIONS.PDF) require approval even for closed schemes. Unclear if they apply.                                                                                                                                                                                                   | 3c         |
| Does the June 2026 payment data rule bind us?                                                              | Payment data made in Nigeria [must be stored there](https://www.mondaq.com/nigeria/financial-services/1812264/cbns-data-localisation-directive-compliance-considerations-for-payment-system-participants) from 1 January 2027. We host in Nigeria to be safe.                                                                                                                                                                        | 3b         |
| May we take commission on electricity?                                                                     | Not established.                                                                                                                                                                                                                                                                                                                                                                                                                     | 5b         |
| Must we, and each estate, register with the data protection regulator? What contract is needed between us? | Registration depends on [size tiers](https://ndpc.gov.ng/Files/registration.pdf). Serious breaches must be [reported within 72 hours](https://www.mondaq.com/nigeria/data-protection/1371660/data-breaches-compliance-obligations-under-the-nigerian-data-protection-act-2023).                                                                                                                                                      | 2c         |
| Are the proposed data periods right?                                                                       | See [data model](data-model.md#how-long-we-keep-data).                                                                                                                                                                                                                                                                                                                                                                               | 2c         |
| What can an estate do about unpaid dues?                                                                   | A Lagos court upheld agreed charges and [criticised restricting movement](https://www.thisdaylive.com/2022/05/12/court-upholds-estate-mgts-authority-to-fix-service-charges/). A federal court held that residents [can't be made to join or pay an association](https://lawracles.com/estate-residents-cant-be-compelled-to-pay-dues-court-rules/).                                                                                 | 3a wording |

## For providers

| Who             | Question                                                                                            | Blocks |
| --------------- | --------------------------------------------------------------------------------------------------- | ------ |
| Paystack        | Can each estate's account split our charge to a Vento account, with a different amount per payment? | 3b     |
| Paystack        | On a split payment, who is debited for refunds and chargebacks? Third parties say the main account. | 3b     |
| Paystack        | When do each side's funds settle, and is VAT added to the fee?                                      | 3b     |
| Apple           | Is the emergency alert acceptable, given its rule on crime-reporting apps?                          | 6a     |
| Token providers | Which support the pilot's meters, a status check and a test token?                                  | 5c     |
| Hosting         | Which Nigerian provider gives PostgreSQL, backups, file storage and key storage we can rely on?     | 2c     |

## For the owner

| Question                                                                                                           | Our working choice until you say otherwise                                                  |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Which estate is the pilot? State, homes, gates, manager, meters. Share it privately, as this repository is public. | None. Needed before 2c.                                                                     |
| The name "Vento" is already taken on Apple's store in Nigeria. What should the listing say?                        | "Vento Estates". Google Play and the trademark registry are still to check.                 |
| Who pays each charge, owner or tenant?                                                                             | The estate chooses for each charge. Default: occupier for service charge, owner for levies. |
| If a payment is refunded, do we return our collection charge?                                                      | Yes, as a credit on the estate's next Vento bill.                                           |
| How long can a gate phone work offline before passes turn amber?                                                   | 12 hours. The estate may choose 1 to 24.                                                    |
| How long are visitor names kept?                                                                                   | 90 days.                                                                                    |
| Our monthly fee, percentage and cap?                                                                               | No default. Must be set before the first paying estate.                                     |
| One current owner and one main tenant per home, with everyone else as household? | Yes. One clear person to bill. See the [1b spec](specs/1b-people-and-admins.md). |
| Should the committee see residents' phone numbers? | No. They are hidden from the committee. Managers and the owner contact see them. The committee still sees the number of anyone with a role, such as a guard, even if they also live there. |

## For an accountant

- VAT on our monthly fee and collection charge.
- Whether e-invoicing rules apply to us or to estates.
- How long estates must keep money records.
