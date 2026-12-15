#!/bin/bash
# Runs after the .deb is removed. electron-builder fills in the ${...} names.

if type update-alternatives >/dev/null 2>&1; then
    update-alternatives --remove '${executable}' '/opt/${sanitizedProductName}/${executable}'
else
    rm -f '/usr/bin/${executable}'
fi

# Unload the AppArmor profile before deleting it, so it is not left in the kernel until a reboot.
PROFILE='/etc/apparmor.d/${executable}'
if [ -f "$PROFILE" ]; then
    if apparmor_status --enabled >/dev/null 2>&1; then
        if ! { [ -x /usr/bin/ischroot ] && /usr/bin/ischroot; } && hash apparmor_parser 2>/dev/null; then
            apparmor_parser --remove "$PROFILE" || true
        fi
    fi
    rm -f "$PROFILE"
fi
