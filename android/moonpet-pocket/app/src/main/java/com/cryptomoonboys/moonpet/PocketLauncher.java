package com.cryptomoonboys.moonpet;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

public final class PocketLauncher extends Activity {
    private static final Uri POCKET_URL =
            Uri.parse("https://cryptomoonboys.com/moonpet-game.html?mode=pocket");
    private static final String CUSTOM_TAB_SESSION = "android.support.customtabs.extra.SESSION";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Intent launch = new Intent(Intent.ACTION_VIEW, POCKET_URL);
        launch.addCategory(Intent.CATEGORY_BROWSABLE);
        Bundle options = new Bundle();
        // A null Custom Tabs session requests a browser tab without a bound service.
        // Browsers without Custom Tabs handle this as an ordinary HTTPS navigation.
        options.putBinder(CUSTOM_TAB_SESSION, null);
        launch.putExtras(options);

        try {
            startActivity(launch);
        } catch (ActivityNotFoundException unavailable) {
            Toast.makeText(this, "Install or enable a browser to open Moonpet Pocket.",
                    Toast.LENGTH_LONG).show();
        } finally {
            finish();
        }
    }
}
