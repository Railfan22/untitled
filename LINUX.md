# Light Spark on Linux

For ordinary 64-bit (x86) computers. There's no version for Raspberry Pi or other ARM computers yet.

## Download

From the [Latest Build release](https://github.com/Olliebobsg123/untitled/releases/tag/latest-build):

- `Lighting-Console-linux.AppImage` works on most Linuxes, and updates itself when you quit.
- `Lighting-Console-linux.deb` installs on Ubuntu, Linux Mint and Debian. It tells you when there's a new version, and you download it yourself.

## Open the AppImage

1. Right-click the file, choose **Properties**, and turn on **Executable as Program** (or **Allow executing file as program**).
2. Double-click it.

Or in a terminal, in the folder it's in:

```
chmod +x Lighting-Console-linux.AppImage
./Lighting-Console-linux.AppImage
```

If it says **FUSE** is missing, install it: `sudo apt install fuse3`.

## Install the .deb

Double-click it, or in a terminal:

```
sudo apt install ./Lighting-Console-linux.deb
```

## USB DMX adaptors

Linux doesn't let programs use USB adaptors until you're in the `dialout` group. Do this once, then restart the computer:

```
sudo usermod -aG dialout $USER
```

On Arch and Manjaro the group is called `uucp`. Art-Net and sACN don't need this.

## What's different

- The lock screen opens with a PIN or your phone, not a fingerprint.
- QLab only runs on a Mac, but Light Spark on Linux can still talk to one over the network.
