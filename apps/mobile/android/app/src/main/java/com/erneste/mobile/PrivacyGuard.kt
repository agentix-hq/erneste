package com.erneste.mobile

import android.app.Activity
import android.view.WindowManager

object PrivacyGuard {
    fun setSecure(activity: Activity, secure: Boolean) {
        activity.runOnUiThread {
            if (secure) activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
            else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }
}
