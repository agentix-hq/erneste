package com.erneste.mobile

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle

/** The main host activity should consume this extra in both onCreate and onNewIntent. */
internal object TalkEntry {
    const val EXTRA_TAB = "com.erneste.mobile.EXTRA_TAB"
    const val TAB_TALK = "talk"
    fun intent(context: Context): Intent? = context.packageManager
        .getLaunchIntentForPackage(context.packageName)
        ?.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        ?.putExtra(EXTRA_TAB, TAB_TALK)
}

class AssistActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        TalkEntry.intent(this)?.let { startActivity(it) }
        finish()
    }
}
