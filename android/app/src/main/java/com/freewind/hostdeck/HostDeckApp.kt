package com.freewind.hostdeck

import android.app.Application
import com.freewind.hostdeck.privilege.PrivilegeEngine

class HostDeckApp : Application() {
    lateinit var config: AgentConfig
        private set
    lateinit var privilege: PrivilegeEngine
        private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        config = AgentConfig(this)
        privilege = PrivilegeEngine(this)
        privilege.init()
    }

    companion object {
        @Volatile
        lateinit var instance: HostDeckApp
            private set
    }
}
