# Saros 20 Card

A Home Assistant dashboard card for the **Roborock Saros 20** that works like the phone app: a home
screen, your map with rooms you can tap, your app routines, cleaning history and wear parts.

![Map with two rooms picked](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/rooms.png)

Pick your vacuum and you are done. The card finds everything else from it, whatever your entities are
called and whatever language Home Assistant runs in. There are no helpers, scripts or other cards to install.

[Every page](#every-page) · [Install](#install) · [Settings](#settings) · [Save a map of each clean](#save-a-map-of-each-clean-optional) · [Good to know](#good-to-know)

## Every page

The pictures show a made-up home.

### Home

![Home screen](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/home.png)

- **Top line:** when the last clean started, how long it took and the area it covered. Tap it for History.
- **Name, battery and status.** **Enter** opens the map.
- **Tiles:** *Clean all* starts a clean of the whole map. Then comes one tile for each routine you made in the
  Roborock app; tap to run it. *Rooms*, at the end, goes to the map. Swipe the row to see them all.
- **Message line:** problems with the robot or dock, such as a water tank that needs attention. During a clean it
  shows the room, progress and area, and afterwards the time left to dry the mop.
- **Wear parts:** life left for the brushes, filter, sensors and dock strainer, in orange below 40%. Tap a
  number for its details. The round arrow resets the counter after you fit a new part, and asks first.
- **Pause** (or **Resume**) and **Dock**.

### Map: clean rooms

![Room tab with two rooms picked](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/rooms.png)

- **Tap the rooms you want**, on the shape or the name. Picked rooms get a white outline. Tap again to unpick.
- **The round button** starts the clean. While the robot works, it pauses and resumes.
- **The left button** opens the settings above it: mode, suction and water, with the options your robot reports.
  They change the robot's own settings, as they do in the app.
- **Show robot map** switches to the robot's own picture.

The card draws this map itself, from the robot's map. If you map your home again, the shapes follow.

### Map: clean everything

![Full tab](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/full.png)

The **Full** tab cleans every room with the current settings.

### Map: routines

![Routine tab](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/routines.png)

The **Routine** tab has every routine from the Roborock app in one place. A routine uses the settings saved in it.

### Map: while it works

![The robot's own map during a clean](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/working.png)

During a clean the card shows the robot's own map, with the robot and its path. **Show rooms** switches back.

### History

![List of cleans](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/history.png)

- **Left:** total area, time and number of cleans over the robot's life.
- **Right:** the cleans of the last 10 days. Green finished, orange was interrupted, and grey means Home Assistant
  did not record enough to tell. Tap one to open it.

### One clean

![Timeline and map of one clean](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/clean.png)

- **Timeline:** when it started, which rooms it cleaned, pauses, mop washing, bin emptying and the end.
- **Map:** the robot's map as it was after that clean. This needs
  [a small automation](#save-a-map-of-each-clean-optional); without it you see a drawing of the robot.

### On a phone

<p>
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-home.png" width="260" alt="Home screen on a phone">
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-rooms.png" width="260" alt="Map on a phone">
<img src="https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/phone-history.png" width="260" alt="History on a phone">
</p>

The same pages, stacked for a narrow screen.

## You need

- Home Assistant **2026.3** or newer
- The built-in [Roborock integration](https://www.home-assistant.io/integrations/roborock/)

Built for and tested on a Saros 20. Other Roborock robots use the same integration and may work, but they
have not been tested. If you try one, please open an issue and say how it went.

## Install

**Home Assistant 2026.11 or newer**

[![Open this repository in the Marketplace](https://my.home-assistant.io/badges/marketplace_repository.svg)](https://my.home-assistant.io/redirect/marketplace_repository/?owner=whoamiTM&repository=saros-20-card&category=plugin)

Use the button, or go to Settings → Marketplace → Add from link and enter `whoamiTM/saros-20-card`. Adding by link
asks you to connect a GitHub account once.

**Older versions, with HACS**

HACS → ⋮ → Custom repositories: add `https://github.com/whoamiTM/saros-20-card`
with type **Dashboard**, then download it.

Reload your browser. Then edit a dashboard, choose **Add card**, and search for **Saros 20 Card**.

## Settings

All of these are in the visual editor.

| Option | Needed | What it does |
|---|---|---|
| `entity` | yes | Your vacuum |
| `name` | no | Title. Default: the robot's name |
| `image` | no | Your own picture, for example `/local/my-robot.png` |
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
picture is skipped. This needs the `/media` folder that Home Assistant OS and Container installs have.

## Good to know

**No rooms to pick?** Home Assistant must know which robot room is which area. Open the vacuum, go to its
settings, choose **Map vacuum segments to areas** and save. The card shows the rooms of the map in use.

**A room is a button instead of a shape?** The card tells rooms apart by the colour Home Assistant gives each
room number, and some numbers share a colour (2 and 12, 8 and 13, 10 and 15, and any two that are 16 apart).
When two such rooms are on one map the card does not guess: both get a button under the map.

**Where is the robot?** While it works, the map screen shows the robot's own picture with its path. The button
at the top switches between that and your rooms.

**No reset buttons on the wear parts?** Home Assistant turns them off by default. Open the Roborock device,
find the "Reset … consumable" buttons and enable them.

**A new routine is missing?** Reload the Roborock integration.

**Mode, suction and water** change the robot's own settings, as they do in the app. App routines use the
settings saved in the routine.

**History** is read from Home Assistant's recorder. If you keep fewer than 10 days, or exclude the robot's
sensors, you see less. A clean started from the Roborock app shows as "Clean", because Home Assistant is not
told which routine the app started. Pressing Dock in the middle of a clean can show it as finished.

**The picture** is a drawing. Roborock's product photos are copyrighted, so none are included.

## Development

`dist/saros-20-card.js` is the source; there is no build step and there are no dependencies.
`npm test` runs the card in headless Chrome (Node 22 or newer) against a made-up home.

---

Unofficial. Not made by, affiliated with or endorsed by Roborock. [MIT License](LICENSE).
