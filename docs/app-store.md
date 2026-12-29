# App Store

What to enter in App Store Connect for the first iPhone and iPad version, and what is left to do. Written 29 December 2026.

## Listing

| Field | Text |
|---|---|
| Name | Serpentine: Indoor Cycling |
| Subtitle | Real roads on your trainer |
| Bundle ID | `at.skyline.serpentine` |
| Category | Health & Fitness, second: Sports |
| Price | Free |
| Keywords | `smart trainer,bike,ftms,climb,alpe,stelvio,workout,ftp,erg,gpx,virtual ride,cadence,watts,home` |
| Support URL | https://rideserpentine.com/contact |
| Privacy policy | https://rideserpentine.com/privacy |

**Promotional text:** Ride Stelvio, Alpe d'Huez or a loop through London at home, in 3D and with the real gradients. Free and open source.

**Description**

> Serpentine puts real roads on your smart trainer. Roads, gradients, forests and buildings come from map and elevation data, and your trainer gets harder when the road gets steeper.
>
> • Famous climbs, city loops and flat rides, from Stelvio to Central Park
> • Your own roads: import a GPX file or draw a route on the map
> • Workouts with ERG mode, training plans and a ramp test for your FTP
> • Group rides and races with friends, by invite code
> • Virtual shifting, also with the Zwift Ride controllers
> • Every ride saved as a .fit file that you can upload to Strava
> • An optional free account that keeps your rides the same on iPhone, iPad and Mac
>
> No subscription, no ads, no account needed. The code is open source.
>
> You need a Bluetooth smart trainer that speaks FTMS. A Bluetooth power meter works too, without the changing resistance. Without either you can look around every road with the simulator.
>
> Runs on iPad (10th generation), iPad Air (4th generation), iPad mini (6th generation), iPad Pro with an M chip, iPhone 12 Pro, iPhone 13 Pro, iPhone 14 and newer models with at least 6 GB of memory. Needs iOS or iPadOS 27 and an internet connection.
>
> Serpentine is not affiliated with Zwift or Strava.

**What's New:** the section of the version in `CHANGELOG.md`.

## Answers

- **App privacy:** *Data linked to you*: Email Address (Apple counts a hashed one too) and User ID, for the account, app functionality only. No
  tracking. *Fitness* isn't declared: Apple means data stored "in a readable form", and the account's contents are sealed on the
  device ([sync.md](sync.md)). Group rides send the name, power and position to the others in the ride while it lasts.
- **Encryption:** exempt, `ITSAppUsesNonExemptEncryption` is set. The app uses the system's own HTTPS and Web Crypto.
- **Age rating:** nothing on the list applies. There is no chat.
- **Content rights:** it shows third-party map data under open licences. The credits are under Settings, Map data. Esri's aerial photos are
  not under an open licence: read their terms for a public app first.
- **Account deletion:** Settings, Account, Delete account. It happens at once and the app confirms it.

**Review notes**

> No login is needed. No trainer at hand: tap "Connect devices", switch on the simulator, then "Ride Gaisberg". The app uses Bluetooth for smart trainers, power meters, heart-rate straps and Zwift Ride controllers. It has no background mode: a ride pauses when the app leaves the screen.

Apple has asked for a screen recording from a real device before, so record one: launch, connect the trainer, ride a minute, end the ride.

## Left to do

- [ ] A real ride with a trainer on the iPad and the iPhone (checklist in [ios.md](ios.md))
- [ ] Privacy page: the app, accounts and group rides are missing
- [ ] App record in App Store Connect, with the bundle ID above
- [ ] Decide on Esri's photos
- [ ] Raise `CURRENT_PROJECT_VERSION`, archive in Xcode, upload, TestFlight first
- [ ] Screenshots: iPhone 6.9 inch and iPad 13 inch
