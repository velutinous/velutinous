# sleight

Control a Windows PC with your hands and a webcam. Point to move the mouse, pinch to click, turn an invisible knob for volume.

![A hand drawn in raised silver lines, pointing](docs/sleight.png)

## Start it

Unpack the download and double-click `Start sleight.bat`. Press **Start the camera**, allow the camera, and hold up an open hand. Close the window to stop.

There is nothing to install. It needs Windows 10 or 11, a webcam, and Microsoft Edge or Google Chrome. Windows may warn about a file from the internet, because the download is not signed.

From a clone of this repository, run `node scripts/build.mjs` once first. It fetches the hand tracker.

| Do this | On the PC |
|-|-|
| Hold up an open hand | Start listening |
| Point | Move the pointer |
| Point, then pinch | Click. Keep pinching to drag |
| Two fingers up or down | Scroll |
| Open hand, pinch, twist | Volume |
| Swipe an open hand | Next desktop, track or slide |
| Close your fist | Play or pause. Black screen in Slides |
| Pinch with both hands, pull apart | Zoom |

Choose Desktop, Music or Slides to change what a swipe and a fist do. **Float on top** keeps your hand in a small window over everything else.

## Your camera

The picture is read on your computer, never saved and never sent. The tracking library tries to report usage to Google, and sleight blocks it: the page can only talk to your own PC.

## Staying in charge

- Your real mouse always wins. Move it and your hands pause for about a second.
- If your hand leaves the picture, or the page stops answering, the mouse button is let go.
- The Windows half accepts a short fixed list of actions. It cannot type text, open programs or run commands.
- It listens on this computer only, and needs a new secret each time it starts.

## Limits

- It moves the pointer on your main screen only.
- Windows does not let it control apps that run as administrator.
- It needs reasonable light, and works best with your hand at arm's length from the camera.

## How it works

[MediaPipe](https://ai.google.dev/edge/mediapipe) finds 21 points on each hand. [`gestures.js`](web/gestures.js) turns those into intentions, and [`Sleight.cs`](windows/Sleight.cs) turns intentions into mouse and key presses. It is compiled on your PC by the C# compiler that comes with Windows, so you can read everything that runs.

## Tests

`npm test` checks the gestures at 15, 30 and 60 pictures a second, with shaky points. [`test/windows.ps1`](test/windows.ps1) runs on real Windows and checks that each action reaches another window and that everything else is refused.

MIT licence. MediaPipe and its hand model are Google's, under the Apache 2.0 licence.
