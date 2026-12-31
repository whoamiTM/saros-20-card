# Saros 20 Card

A Home Assistant dashboard card for the **Roborock Saros 20** that looks and works like the phone app, on a
phone or a wall tablet: tap rooms on your own map, run your app routines, and see your cleaning history.

![The card on a tablet](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/home.png)

<p>
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-home.png" width="250" alt="Home on a phone">
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-rooms.png" width="250" alt="Map on a phone">
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-history.png" width="250" alt="History on a phone">
</p>

Pick your vacuum and you are done. The card finds everything else from it, whatever your entities are
called and whatever language Home Assistant runs in. There are no helpers, scripts or other cards to install.

[Every page](#every-page) · [Install](#install) · [Settings](#settings) · [Save a map of each clean](#save-a-map-of-each-clean-optional) · [Good to know](#good-to-know)

## Every page

The home, map and history in these pictures are made up.

### Home

![Home on a tablet](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/home.png)

<p>
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-home.png" width="250" alt="Home on a phone">
</p>

- **Top line:** when the last clean started, how long it took and the area it covered. Tap it for History.
- **The robot**, its name, battery and status. **Enter** opens the map.
- **Tiles:** *Clean* starts a clean of the whole map. Then comes one tile for each routine you made in the
  Roborock app; tap to run it. *More* opens all routines. Swipe the row, or drag it with a mouse,
  to see the rest.
- **Message line:** problems with the robot or dock, such as a water tank that needs attention. During a clean it
  shows the room, progress and area, and afterwards the time left to dry the mop.
- **Wear parts:** life left for the brushes, filter, sensors and dock strainer, in orange below 40%. Tap a
  number for its details. The round arrow resets the counter after you fit a new part, and asks first.
- **Pause** (or **Resume**) and **Dock**. On a phone these show during a clean; Dock is always on the map page.

### Map: clean rooms

![Room tab on a tablet](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/rooms.png)

<p>
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-rooms.png" width="250" alt="Two rooms picked on a phone">
</p>

- **Tap the rooms you want.** Picked rooms get a white outline. Tap again to unpick.
- **The round button** starts the clean. While the robot works, it pauses and resumes.
- **Full**, next to Room, cleans everything with the current settings.
- **Show robot map** (the map button on a phone) switches to the robot's own picture.
- **Long names on a phone** go on two lines or in smaller type. A name that still does not fit its room gets a button
  under the map; the room itself shows only its icon.

The card draws this map itself, from the robot's map. If you map your home again, the shapes follow; a new
room appears once you have given it an area (see [Good to know](#good-to-know)).

### Cleaning settings

<p>
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-settings.png" width="250" alt="Settings sheet on a phone">
</p>

Tap the button left of the round one: **vacuum or mop**, **suction**, **water** and **route**, with the options your
robot reports. They change the robot's own settings, as they do in the app.
Vacuum or mop needs Home Assistant 2026.8; before that the choice is not there.

### Routines

![Routine tab on a tablet](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/routines.png)

<p>
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-routines.png" width="250" alt="Routine tab on a phone">
</p>

Every routine from the Roborock app in one place. Tap one to start it. A routine uses the settings saved in it.

### While it works

![The robot's own map during a clean](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/working.png)

<p>
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-working.png" width="250" alt="A clean in progress on a phone">
</p>

During a clean the card shows the robot's own map, with the robot and its path.

### History

![History on a tablet](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/history.png)

<p>
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-history.png" width="250" alt="History on a phone">
</p>

- **Totals** over the robot's life: area, time and number of cleans.
- **Cleaning:** the cleans of the last 10 days. Green finished, orange was interrupted, and grey means Home
  Assistant did not record enough to tell. **Cruise** lists the robot's patrols; like the app,
  it gives each a green tick however it ended. Tap one to open it.

### One clean

![Map and timeline of one clean on a tablet](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/clean.png)

<p>
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-clean.png" width="250" alt="One clean on a phone">
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-timeline.png" width="250" alt="Its timeline on a phone">
</p>

- **Map:** the robot's map as it was after that clean. This needs
  [a small automation](#save-a-map-of-each-clean-optional); without it you see the robot instead.
- **Details:** when it started, which rooms it cleaned, pauses, mop washing, bin emptying and the end.

## You need

- Home Assistant **2026.3** or newer
- The built-in [Roborock integration](https://www.home-assistant.io/integrations/roborock/)

Built for and tested on a Saros 20. Other Roborock robots use the same integration and may work, but they
have not been tested. If you try one, please open an issue and say how it went.

## Install

**Home Assistant 2026.11 or newer**

[![Open this repository in the Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=whoamiTM&repository=saros-20-card&category=plugin)

Go to Settings → Marketplace and search for **Saros 20 Card**, or use the button. On the page of the card, select
**Install**, and **Install** again to confirm.
If you manage dashboard resources in YAML, add the resource that the dialog shows.

**Older versions, with HACS**

Open HACS, search for **Saros 20 Card**, then download it.

**If search does not find it**

- Marketplace: Settings → Marketplace → Add from link, and enter `whoamiTM/saros-20-card`. This asks you to connect a
  GitHub account once.
- HACS: ⋮ → Custom repositories, and add `https://github.com/whoamiTM/saros-20-card` with type **Dashboard**.

**After installing**

Reload your browser. Then edit a dashboard, choose **Add card**, and search for **Saros 20 Card**.

## Settings

All of these are in the visual editor.

| Option | Needed | What it does |
|---|---|---|
| `entity` | yes | Your vacuum |
| `name` | no | Title. Default: the robot's name |
| `image` | no | Your own picture instead of the Saros 20: upload one, pick one from your media, or use an address such as `/local/my-robot.png` |
| `map_rotation` | no | Turn the map clockwise: `0`, `90`, `180` or `270` |

```yaml
type: custom:saros-20-card
entity: vacuum.saros_20
```

## Save a map of each clean (optional)

A card only runs while someone has it open, so an automation has to save the pictures. Import the blueprint,
create an automation from it, and choose your robot's **Last clean end** sensor, **Cleaning** sensor and map:

[![Import the blueprint](https://my.home-assistant.io/badges/blueprint_import.svg)](https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=https%3A%2F%2Fgithub.com%2FwhoamiTM%2Fsaros-20-card%2Fblob%2Fmain%2Fblueprints%2Fautomation%2Fsave_map.yaml)

From then on, each clean in History shows its map. The pictures are in Media → My media → saros-20-card, about
50 KB each. Nothing deletes old ones for you. If a new clean starts within two minutes of the last one, that
picture is skipped, and so is one when Home Assistant got no new map from the robot. This needs the `/media` folder that Home Assistant OS and Container installs have.
If you set `media_dirs` in `configuration.yaml`, it needs an entry `local: /media`: the card looks there.

## Good to know

**No rooms to pick?** Home Assistant must know which robot room is which area. Open the vacuum, go to its
settings, choose **Map vacuum segments to areas** and save. The card shows the rooms of the map in use.

**A room is a button instead of a shape?** The card tells rooms apart by the colour Home Assistant gives each
room number, and some numbers share a colour (2 and 12, 8 and 13, 10 and 15, and any two that are 16 apart).
When two such rooms are on one map the card does not guess: both get a button under the map.

**The wrong name on a shape?** Give every room a name in the Roborock app, then open the map again. The robot
does not tell Home Assistant about rooms without a name, so the card can take one for a named room of the same
colour.

**Changed rooms or the map in the Roborock app?** Reload the Roborock integration, so Home Assistant sees the change,
then do **Map vacuum segments to areas** again. The robot can give a
room's number to another room. The card leaves out rooms whose name changed since you matched them, and says so.

**Where is the robot?** While it works, the map screen shows the robot's own picture with its path. The button
at the top switches between that and your rooms, to tap them.

**No reset buttons on the wear parts?** Home Assistant turns them off by default. Open the Roborock device,
find the "Reset … consumable" buttons and enable them. The two for the dock need Home Assistant 2026.6.

**A routine is missing, or all of them?** Reload the Roborock integration. Home Assistant reads them only when it
starts, and leaves them out if Roborock's servers did not answer then.

**Mode, suction, water and route** change the robot's own settings, as they do in the app. App routines use the
settings saved in the routine.

**History** is read from Home Assistant's recorder. If you keep fewer than 10 days, or exclude the robot's
sensors, you see less. A clean started from the Roborock app shows as "Clean", because Home Assistant is not
told which routine the app started. Pressing Dock in the middle of a clean can show it as finished. A
routine that failed to start can lend its name to a clean you start within the next two minutes.

**Language:** the card's own buttons and messages are in English. States, options and dates follow Home Assistant's
language.

**Not in the card:** zones, the camera, map editing, schedules and the number of passes. Use the Roborock app for those.

## Development

`dist/saros-20-card.js` is the source; there is no build step and there are no dependencies.
`npm test` runs the card in headless Chrome (Node 22 or newer) against a made-up home.

---

Unofficial. Not made by, affiliated with or endorsed by Roborock. The code is under the [MIT License](LICENSE).
The product photo of the Saros 20 belongs to Roborock and is not covered by it.
