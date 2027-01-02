# What others have made

wsctl is under the license in [LICENSE](LICENSE). These parts of what it contains, or shows, were made by others, who want to
be named with it. The packages that it runs with have their licenses beside them in `node_modules`, and those whose code is in the
scripts of its pages have them in `dist/client/licenses.txt`. The website has them in `licenses.txt`, and its demo in
`demo/licenses.txt`.

## Formats of addresses

The fields that an address has in each country, their order, and the form of postcodes come from the
[Address Validation Metadata](https://github.com/google/libaddressinput) of **Google**, under the license
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). wsctl has them from the package
[lib-address](https://github.com/LancelotP/lib-address), which has changed their form, and adds names and rules of its own.

## Tax rates of the European Union

The rates of the member states come from
[TEDB](https://ec.europa.eu/taxation_customs/tedb/), the database "Taxes in Europe" of the **European Commission**,
© European Union, under the license [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). They are not in wsctl, which asks for
them when an operator wants them. Of the answer it keeps the standard rate of each state, and leaves that as it is.

## Exchange rates

The reference rates come from the [**European Central
Bank**](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html), which
gives them away free of charge. They are not in wsctl either. Where the default currency is not the euro, wsctl converts
them.

## The console of a machine

It is [noVNC](https://github.com/novnc/noVNC), where its source is, under the Mozilla Public License 2.0. wsctl has not
changed it.

## Files with their licenses in the source

- The typefaces Inter, in `src/website/public/inter-license.txt`, and Noto Serif, in `plugins/themes/fonts/OFL.txt`, under
  the SIL Open Font License 1.1.
- The list of passwords that many people use, from SecLists, in `src/server/security/leaked.bin.license`, under the MIT License.
