#!/bin/bash
# Runs after the .deb is installed. electron-builder fills in the ${...} names; use $NAME (no braces)
# for shell variables. Based on electron-builder's own template (MIT), plus the AppArmor profile that
# Ubuntu 24.04+ needs; electron-builder 25 does not install one.

APP_DIR='/opt/${sanitizedProductName}'

# Put the launcher on PATH as /usr/bin/${executable}.
if type update-alternatives >/dev/null 2>&1; then
    # Remove a previous link that does not use update-alternatives.
    if [ -L '/usr/bin/${executable}' -a -e '/usr/bin/${executable}' -a "`readlink '/usr/bin/${executable}'`" != '/etc/alternatives/${executable}' ]; then
        rm -f '/usr/bin/${executable}'
    fi
    update-alternatives --install '/usr/bin/${executable}' '${executable}' "$APP_DIR/${executable}" 100 || ln -sf "$APP_DIR/${executable}" '/usr/bin/${executable}'
else
    ln -sf "$APP_DIR/${executable}" '/usr/bin/${executable}'
fi

# Chromium's sandbox: use user namespaces where the kernel allows them, else the SUID helper.
if ! { [[ -L /proc/self/ns/user ]] && unshare --user true; }; then
    chmod 4755 "$APP_DIR/chrome-sandbox" || true
else
    chmod 0755 "$APP_DIR/chrome-sandbox" || true
fi

if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
fi
if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
fi

# Ubuntu 24.04+ restricts user namespaces to apps with an AppArmor profile that allows them; without
# one the app stops at start-up ("The SUID sandbox helper binary was found, but is not configured
# correctly"). Install the profile only where this AppArmor understands it (abi 4.0); older releases
# such as Ubuntu 22.04 run fine without it.
if apparmor_status --enabled >/dev/null 2>&1; then
    PROFILE_SRC="$APP_DIR/resources/apparmor-profile"
    PROFILE_DST='/etc/apparmor.d/${executable}'
    if apparmor_parser --skip-kernel-load --debug "$PROFILE_SRC" >/dev/null 2>&1; then
        cp -f "$PROFILE_SRC" "$PROFILE_DST"
        # Loading into the kernel makes no sense inside a chroot (for example, while building an image).
        if ! { [ -x /usr/bin/ischroot ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
            apparmor_parser --replace --write-cache --skip-read-cache "$PROFILE_DST" || true
        fi
    else
        echo "Skipping the AppArmor profile: this AppArmor version does not support it."
    fi
fi
