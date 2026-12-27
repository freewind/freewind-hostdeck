package com.freewind.hostdeck.http

import org.json.JSONArray
import org.json.JSONObject

fun jsonObj(block: JSONObject.() -> Unit): JSONObject = JSONObject().apply(block)

fun jsonArr(block: JSONArray.() -> Unit): JSONArray = JSONArray().apply(block)

fun JSONObject.putNullable(key: String, value: Any?): JSONObject {
    put(key, value ?: JSONObject.NULL)
    return this
}
