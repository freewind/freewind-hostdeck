package com.freewind.hostdeck.ime

import android.content.Context
import android.graphics.Color
import android.inputmethodservice.InputMethodService
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * 极简远程输入法（IME）：不占屏幕的软键盘，只显示一条状态栏。
 * 通过 InputConnection 直接提交 Unicode 文本、功能键与编辑器动作，彻底规避
 * scrcpy sdk/uhid 与 `adb input text` 的中文、符号与数字乱序问题。
 */
class HostDeckImeService : InputMethodService() {
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    private var editorPackage: String? = null

    @Volatile
    private var editorImeOptions: Int = 0

    @Volatile
    private var editorStarted: Boolean = false

    override fun onCreate() {
        super.onCreate()
        instance = this
    }

    override fun onDestroy() {
        if (instance === this) {
            instance = null
        }
        editorStarted = false
        editorPackage = null
        super.onDestroy()
    }

    override fun onStartInput(attribute: EditorInfo?, restarting: Boolean) {
        super.onStartInput(attribute, restarting)
        editorStarted = attribute != null
        editorPackage = attribute?.packageName
        editorImeOptions = attribute?.imeOptions ?: 0
    }

    override fun onFinishInput() {
        super.onFinishInput()
        editorStarted = false
    }

    override fun onCreateInputView(): View {
        val density = resources.displayMetrics.density
        val padH = (16 * density).toInt()
        val padTop = (14 * density).toInt()
        // 即使系统未下发导航栏 inset，也预留基础底部留白，避免按钮贴底误触。
        val basePadBottom = (18 * density).toInt()
        val btnPadH = (16 * density).toInt()
        val btnPadV = (10 * density).toInt()
        val btnMinHeight = (44 * density).toInt()
        val bar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#0F172A"))
            setPadding(padH, padTop, padH, basePadBottom)
            minimumHeight = (72 * density).toInt()
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
            setOnApplyWindowInsetsListener { view, insets ->
                val navBottom = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    insets.getInsets(
                        WindowInsets.Type.navigationBars() or
                            WindowInsets.Type.mandatorySystemGestures() or
                            WindowInsets.Type.displayCutout()
                    ).bottom
                } else {
                    @Suppress("DEPRECATION")
                    insets.systemWindowInsetBottom
                }
                view.setPadding(padH, padTop, padH, basePadBottom + navBottom)
                insets
            }
            post { requestApplyInsets() }
        }
        val label = TextView(this).apply {
            text = "HostDeck 远程输入中"
            setTextColor(Color.parseColor("#E2E8F0"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val switchBtn = Button(this).apply {
            text = "切回输入法"
            setTextColor(Color.parseColor("#E2E8F0"))
            setBackgroundColor(Color.parseColor("#1E293B"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            isAllCaps = false
            setPadding(btnPadH, btnPadV, btnPadH, btnPadV)
            minHeight = btnMinHeight
            minimumHeight = btnMinHeight
            setOnClickListener {
                val restored = restoreCallback?.invoke() == true
                if (!restored) {
                    val imm = getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
                    imm.showInputMethodPicker()
                }
            }
        }
        bar.addView(label)
        bar.addView(switchBtn)
        return bar
    }

    fun isInputReady(): Boolean = editorStarted && currentInputConnection != null

    fun focusedPackageName(): String? = editorPackage

    fun runOnInputConnection(block: (InputConnection, Int) -> Unit): Result<Unit> {
        val latch = CountDownLatch(1)
        var failure: Throwable? = null
        mainHandler.post {
            try {
                val ic = currentInputConnection
                if (ic == null) {
                    failure = IllegalStateException("当前没有已聚焦的可输入控件")
                } else {
                    block(ic, editorImeOptions)
                }
            } catch (t: Throwable) {
                failure = t
            } finally {
                latch.countDown()
            }
        }
        if (!latch.await(3, TimeUnit.SECONDS)) {
            return Result.failure(IllegalStateException("等待主线程执行输入操作超时"))
        }
        return failure?.let { Result.failure(it) } ?: Result.success(Unit)
    }

    fun commitText(text: String, clearFirst: Boolean): Result<Unit> =
        runOnInputConnection { ic, _ ->
            ic.beginBatchEdit()
            try {
                if (clearFirst) {
                    // selectAll + commitText 可在 EditText / WebView / Compose 中一致替换整段内容。
                    ic.performContextMenuAction(android.R.id.selectAll)
                    ic.commitText(text, 1)
                } else if (text.isNotEmpty()) {
                    ic.commitText(text, 1)
                }
            } finally {
                ic.endBatchEdit()
            }
        }

    fun deleteBackward(count: Int): Result<Unit> =
        runOnInputConnection { ic, _ ->
            if (count > 0) {
                ic.deleteSurroundingText(count, 0)
            }
        }

    fun sendKey(keyCode: Int, metaState: Int): Result<Unit> =
        runOnInputConnection { ic, _ ->
            val now = SystemClock.uptimeMillis()
            val down = KeyEvent(
                now,
                now,
                KeyEvent.ACTION_DOWN,
                keyCode,
                0,
                metaState
            )
            val up = KeyEvent(
                now,
                now,
                KeyEvent.ACTION_UP,
                keyCode,
                0,
                metaState
            )
            ic.sendKeyEvent(down)
            ic.sendKeyEvent(up)
        }

    fun performEditorAction(action: String): Result<Unit> =
        runOnInputConnection { ic, imeOptions ->
            when (action) {
                "newline" -> ic.commitText("\n", 1)
                "done" -> ic.performEditorAction(EditorInfo.IME_ACTION_DONE)
                "go" -> ic.performEditorAction(EditorInfo.IME_ACTION_GO)
                "next" -> ic.performEditorAction(EditorInfo.IME_ACTION_NEXT)
                "search" -> ic.performEditorAction(EditorInfo.IME_ACTION_SEARCH)
                "send" -> ic.performEditorAction(EditorInfo.IME_ACTION_SEND)
                "previous" -> ic.performEditorAction(EditorInfo.IME_ACTION_PREVIOUS)
                "default" -> {
                    val actionId = imeOptions and EditorInfo.IME_MASK_ACTION
                    val noEnterAction = (imeOptions and EditorInfo.IME_FLAG_NO_ENTER_ACTION) != 0
                    val handled = if (!noEnterAction && actionId != EditorInfo.IME_ACTION_NONE && actionId != EditorInfo.IME_ACTION_UNSPECIFIED) {
                        ic.performEditorAction(actionId)
                    } else {
                        false
                    }
                    if (!handled) {
                        val now = SystemClock.uptimeMillis()
                        ic.sendKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER, 0))
                        ic.sendKeyEvent(KeyEvent(now, now, KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ENTER, 0))
                    }
                }
                else -> throw IllegalArgumentException("不支持的编辑器动作：$action")
            }
        }

    companion object {
        @Volatile
        var instance: HostDeckImeService? = null

        @Volatile
        var restoreCallback: (() -> Boolean)? = null
    }
}
