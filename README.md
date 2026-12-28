# Saros 20 Card

A Home Assistant dashboard card for the **Roborock Saros 20** that works like the phone app: a home
screen, the map with your rooms, your app routines, cleaning history and wear parts.

![Home screen of the card](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/home.png)

Pick your vacuum and you are done. The card finds everything else from it, whatever your entities are
called and whatever language Home Assistant runs in. There are no helpers, scripts or other cards to install.

## What it does

- **Start, pause, resume, dock**, and a full clean.
- **Your map, ready to tap:** the card traces your rooms from the robot's own map. Tap the ones you want and press start.
- **Routines:** every routine you made in the Roborock app gets its own button.
- **Mode, suction and water**, using the options your robot reports.
- **History:** the last 10 days, with a timeline of each clean: rooms, pauses, bin emptying, mop washing.
- **A map of each clean** in History, if you add the small automation below.
- **Wear parts** with the life left. The reset buttons ask before they reset anything.
- **Problems** reported by the robot and dock, in plain sight on the home screen.
- Fits a wall tablet or a phone.

![Map screen: traced rooms, mode, suction and start](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/map.png)

![History screen](https://raw.githubusercontent.com/whoamiTM/saros-20-card/main/docs/history.png)

## You need

- Home Assistant **2026.3** or newer
- The built-in [Roborock integration](https://www.home-assistant.io/integrations/roborock/)

Built for and tested on a Saros 20. Other Roborock robots use the same integration and may work, but they
have not been tested. If you try one, please open an issue and say how it went.

## Install

[![Open this repository in Home Assistant](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=whoamiTM&repository=saros-20-card&category=plugin)

- **Home Assistant 2026.11 or newer:** Settings → Marketplace → Add from link, and enter `whoamiTM/saros-20-card`.
- **Older versions, with HACS:** HACS → ⋮ → Custom repositories, add `https://github.com/whoamiTM/saros-20-card`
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
