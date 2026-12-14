import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {Animations} from './Animations.js';
import {Autohide} from './Autohide.js';
import {Badges} from './Badges.js';
import {Blur} from './Blur.js';
import {Colors} from './Colors.js';
import {IconSize} from './IconSize.js';
import {Icons} from './Icons.js';
import {Menu} from './Menu.js';

import {Dash} from 'resource:///org/gnome/shell/ui/dash.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ControlsState} from 'resource:///org/gnome/shell/ui/overviewControls.js';

/* ----- Per-Dock Modules ----- */

export function positionDockHost(host, dash, monitor) {
    const height = host.height > 0
        ? host.height
        : dash.get_preferred_height(monitor.width)[1];
    host.set_position(monitor.x, monitor.y + monitor.height - height);
}

export function createDockModules(dash, host, settings, isDesktop, openPreferences, getMonitor) {
    const colors = new Colors(dash, settings);
    const icons = new Icons(dash, settings);
    const badges = new Badges(dash, settings);
    const animations = new Animations(dash, isDesktop);
    const iconSize = new IconSize(dash, settings, isDesktop);
    const blur = new Blur(dash, host, settings);
    let autohide = null;
    const menu = new Menu(dash, openPreferences, () => autohide?.queueSync());
    autohide = new Autohide(host, dash, settings, isDesktop, () => menu.isOpen, getMonitor);
    return {
        autohide,
        destroy() {
            autohide.destroy();
            animations.destroy();
            badges.destroy();
            blur.destroy();
            colors.destroy();
            icons.destroy();
            iconSize.destroy();
            menu.destroy();
        },
    };
}

/* ----- Secondary Monitor Dock ----- */

export class Dock {
    constructor(settings, monitor, openPreferences) {
        this._settings = settings;
        this._monitor = monitor;
        this._connections = [];
        this._unredirectDisabled = false;
        this._dash = new Dash();
        this._host = new St.Widget({
            name: 'dashcraft-host',
            layout_manager: new Clutter.BinLayout(),
        });
        Main.layoutManager.addChrome(this._host, {
            affectsStruts: false,
            trackFullscreen: true,
        });
        this._dash.x_align = Clutter.ActorAlign.CENTER;
        this._dash.y_align = Clutter.ActorAlign.END;
        this._dash.fixed_position_set = false;
        this._host.add_child(this._dash);
        this._host.width = monitor.width;
        this._dash.setMaxSize(monitor.width, Math.round(monitor.height * 0.16));
        this._modules = createDockModules(this._dash, this._host, settings,
            () => true, openPreferences, () => this._monitor);
        this._positionHost();
        this._connect(this._host, 'notify::height', () => this._positionHost());
        this._connect(this._host, 'notify::visible', () => this._syncUnredirect());
        this._connect(this._host, 'notify::translation-y', () => this._syncUnredirect());
        this._connect(this._dash, 'notify::height', () => this._modules.autohide.queueSync());
        this._connect(this._dash.showAppsButton, 'notify::checked', button => {
            if (button.checked)
                Main.overview.show(ControlsState.APP_GRID);
        });
        this._connect(Main.overview, 'hiding', () => {
            this._dash.showAppsButton.checked = false;
        });
        this._modules.autohide.queueSync();
        this._syncUnredirect();
    }

    _syncUnredirect() {
        if (!this._host || !this._modules)
            return;
        const wantDisabled = this._host.visible && !this._modules.autohide.isFullyHidden();
        this._setUnredirectDisabled(wantDisabled);
    }

    _setUnredirectDisabled(disabled) {
        if (disabled === this._unredirectDisabled)
            return;
        if (typeof global.compositor?.disable_unredirect !== 'function' ||
            typeof global.compositor?.enable_unredirect !== 'function')
            return;
        if (disabled)
            global.compositor.disable_unredirect();
        else
            global.compositor.enable_unredirect();
        this._unredirectDisabled = disabled;
    }

    _positionHost() {
        if (!this._monitor || !this._host || !this._dash)
            return;
        positionDockHost(this._host, this._dash, this._monitor);
        this._modules?.autohide.queueSync();
    }

    _connect(object, signal, callback) {
        this._connections.push([object, object.connect(signal, callback)]);
    }

    /* ----- Cleanup ----- */

    destroy() {
        this._setUnredirectDisabled(false);
        for (const [object, id] of this._connections)
            object.disconnect(id);
        this._connections = [];
        this._modules.destroy();
        Main.layoutManager.removeChrome(this._host);
        this._host.remove_child(this._dash);
        this._dash.destroy();
        this._host.destroy();
        this._dash = this._host = this._modules = this._settings = this._monitor = null;
    }
}