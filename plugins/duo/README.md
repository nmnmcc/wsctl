# @nmnmcc/wsctl-duo

Has [Duo](https://duo.com/) make sure of people as the second step of signing in. wsctl sends them to the pages of Duo, on which they
approve it on their phone, show a security key, or do whatever else your account there allows. Then they come back.

## Settings

- **For**: who can set it up. Duo counts everybody who does as a user of your plan, so for most providers this is the staff.
- **Client ID**, **Client secret** and **API hostname**: of the application at Duo.

Duo knows everybody by the email address with which they signed in to wsctl when they set this up. Later changes of the
address change nothing there. Whoever is no user at Duo yet becomes one, if your policy for new users allows it.

## At Duo

1. Open the Duo Admin Panel, and there "Applications" and "Protect an Application".
2. Choose "Web SDK", and enter in wsctl the client ID, the client secret and the API hostname that its page shows.
