var d=class{constructor(){this.resolve=void 0,this.reject=void 0,this.promise=new Promise((e,t)=>{this.resolve=e,this.reject=t})}async value(){return await this.promise}};function L(a,e,t){let s=new XMLHttpRequest;s.open("GET",a,!0),s.responseType="arraybuffer",s.onload=()=>{s.status==200||s.status==0&&s.response?e(s.response):t()},s.onerror=t,s.send(null)}function k(a,e,t){L(a,s=>{e(new Uint8Array(s))},()=>{if(t)t();else throw new Error(`Loading data file ${a} failed.`)})}async function b(a){let e=a.map(t=>new Promise((s,c)=>{k(t.serverFilename,o=>{s({filename:t.virtualFilename,data:o})},()=>{console.error(`Error fetching file: ${t.serverFilename}`)})}));return await Promise.all(e)}async function v(a){return new Promise((e,t)=>{k(a+"webchuck.wasm",e,t)})}var N=["ck","txt","csv","json","xml","html","js"];function T(a){let e=a.split(".").pop();return N.includes(e)}var m=()=>new d;var i;(function(a){a.CREATE_FILE="createFile",a.CREATE_DIRECTORY="createDirectory",a.RUN_CODE="runChuckCode",a.RUN_CODE_WITH_REPLACEMENT_DAC="runChuckCodeWithReplacementDac",a.REPLACE_CODE="replaceChuckCode",a.REPLACE_CODE_WITH_REPLACEMENT_DAC="replaceChuckCodeWithReplacementDac",a.REMOVE_LAST_CODE="removeLastCode",a.RUN_FILE="runChuckFile",a.RUN_FILE_WITH_REPLACEMENT_DAC="runChuckFileWithReplacementDac",a.RUN_FILE_WITH_ARGS="runChuckFileWithArgs",a.REPLACE_FILE="replaceChuckFile",a.REPLACE_FILE_WITH_REPLACEMENT_DAC="replaceChuckFileWithReplacementDac",a.REPLACE_FILE_WITH_ARGS="replaceChuckFileWithArgs",a.REMOVE_SHRED="removeShred",a.IS_SHRED_ACTIVE="isShredActive",a.SIGNAL_EVENT="signalChuckEvent",a.BROADCAST_EVENT="broadcastChuckEvent",a.LISTEN_FOR_EVENT_ONCE="listenForChuckEventOnce",a.START_LISTENING_FOR_EVENT="startListeningForChuckEvent",a.STOP_LISTENING_FOR_EVENT="stopListeningForChuckEvent",a.SET_INT="setChuckInt",a.GET_INT="getChuckInt",a.SET_FLOAT="setChuckFloat",a.GET_FLOAT="getChuckFloat",a.SET_STRING="setChuckString",a.GET_STRING="getChuckString",a.SET_INT_ARRAY="setGlobalIntArray",a.GET_INT_ARRAY="getGlobalIntArray",a.SET_INT_ARRAY_VALUE="setGlobalIntArrayValue",a.GET_INT_ARRAY_VALUE="getGlobalIntArrayValue",a.SET_ASSOCIATIVE_INT_ARRAY_VALUE="setGlobalAssociativeIntArrayValue",a.GET_ASSOCIATIVE_INT_ARRAY_VALUE="getGlobalAssociativeIntArrayValue",a.SET_FLOAT_ARRAY="setGlobalFloatArray",a.GET_FLOAT_ARRAY="getGlobalFloatArray",a.SET_FLOAT_ARRAY_VALUE="setGlobalFloatArrayValue",a.GET_FLOAT_ARRAY_VALUE="getGlobalFloatArrayValue",a.SET_ASSOCIATIVE_FLOAT_ARRAY_VALUE="setGlobalAssociativeFloatArrayValue",a.GET_ASSOCIATIVE_FLOAT_ARRAY_VALUE="getGlobalAssociativeFloatArrayValue",a.SET_PARAM_INT="setParamInt",a.GET_PARAM_INT="getParamInt",a.SET_PARAM_FLOAT="setParamFloat",a.GET_PARAM_FLOAT="getParamFloat",a.SET_PARAM_STRING="setParamString",a.GET_PARAM_STRING="getParamString",a.GET_CHUCK_NOW="getChuckNow",a.CLEAR_INSTANCE="clearChuckInstance",a.CLEAR_GLOBALS="clearGlobals"})(i||(i={}));var r;(function(a){a.INIT_DONE="initCallback",a.PRINT="console print",a.EVENT="eventCallback",a.INT="intCallback",a.FLOAT="floatCallback",a.STRING="stringCallback",a.INT_ARRAY="intArrayCallback",a.FLOAT_ARRAY="floatArrayCallback",a.NEW_SHRED="newShredCallback",a.REPLACED_SHRED="replacedShredCallback",a.REMOVED_SHRED="removedShredCallback"})(r||(r={}));var h=class a extends window.AudioWorkletNode{constructor(e,t,s,c=2){super(t,"chuck-node",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[c],processorOptions:{chuckID:a.chuckID,srate:t.sampleRate,preloadedFiles:e,wasm:s}}),this.deferredPromises={},this.deferredPromiseCounter=0,this.eventCallbacks={},this.eventCallbackCounter=0,this.isReady=m(),this.chugins=[],this.port.onmessage=this.receiveMessage.bind(this),this.onprocessorerror=o=>console.error(o),a.chuckID++}static async init(e,t,s=2,c="https://chuck.stanford.edu/webchuck/src/"){let o=!1;t===void 0&&(t=new AudioContext,o=!0),e=e.concat(a.chuginsToLoad);let E,f;try{let l=await Promise.all([v(c),t.audioWorklet.addModule(c+"webchuck.js"),b(e)]);E=l[0],f=l[2]}catch(l){throw l}let u=new a(f,t,E,s);return u.chugins=a.chuginsToLoad.map(l=>l.virtualFilename.split("/").pop()),a.chuginsToLoad=[],o&&u.connect(t.destination),t.destination.channelCount=s,await u.isReady.promise,u}nextDeferID(){let e=this.deferredPromiseCounter++;return this.deferredPromises[e]=m(),e}createFile(e,t,s){this.sendMessage(i.CREATE_FILE,{directory:e,filename:t,data:s})}createDirectory(e,t){this.sendMessage(i.CREATE_DIRECTORY,{parent:e,name:t})}async loadFile(e){let t=e.split("/").pop(),s=T(t);return fetch(e).then(c=>s?c.text():c.arrayBuffer()).then(c=>{s?this.createFile("",t,c):this.createFile("",t,new Uint8Array(c))}).catch(c=>{throw new Error(c)})}static loadChugin(e){a.chuginsToLoad.push({serverFilename:e,virtualFilename:"/chugins/"+e.split("/").pop()})}loadedChugins(){return this.chugins}runCode(e){let t=this.nextDeferID();return this.sendMessage(i.RUN_CODE,{callback:t,code:e}),this.deferredPromises[t].value()}runCodeWithReplacementDac(e,t){let s=this.nextDeferID();return this.sendMessage(i.RUN_CODE_WITH_REPLACEMENT_DAC,{callback:s,code:e,dac_name:t}),this.deferredPromises[s].value()}replaceCode(e){let t=this.nextDeferID();return this.sendMessage(i.REPLACE_CODE,{callback:t,code:e}),this.deferredPromises[t].value()}replaceCodeWithReplacementDac(e,t){let s=this.nextDeferID();return this.sendMessage(i.REPLACE_CODE_WITH_REPLACEMENT_DAC,{callback:s,code:e,dac_name:t}),this.deferredPromises[s].value()}removeLastCode(){let e=this.nextDeferID();return this.sendMessage(i.REMOVE_LAST_CODE,{callback:e}),this.deferredPromises[e].value()}runFile(e){let t=this.nextDeferID();return this.sendMessage(i.RUN_FILE,{callback:t,filename:e}),this.deferredPromises[t].value()}runFileWithReplacementDac(e,t){let s=this.nextDeferID();return this.sendMessage(i.RUN_FILE_WITH_REPLACEMENT_DAC,{callback:s,dac_name:t,filename:e}),this.deferredPromises[s].value()}runFileWithArgs(e,t){let s=this.nextDeferID();return this.sendMessage(i.RUN_FILE_WITH_ARGS,{callback:s,colon_separated_args:t,filename:e}),this.deferredPromises[s].value()}runFileWithArgsWithReplacementDac(e,t,s){let c=this.nextDeferID();return this.sendMessage(i.RUN_FILE_WITH_ARGS,{callback:c,colon_separated_args:t,dac_name:s,filename:e}),this.deferredPromises[c].value()}replaceFile(e){let t=this.nextDeferID();return this.sendMessage(i.REPLACE_FILE,{callback:t,filename:e}),this.deferredPromises[t].value()}replaceFileWithReplacementDac(e,t){let s=this.nextDeferID();return this.sendMessage(i.REPLACE_FILE_WITH_REPLACEMENT_DAC,{callback:s,dac_name:t,filename:e}),this.deferredPromises[s].value()}replaceFileWithArgs(e,t){let s=this.nextDeferID();return this.sendMessage(i.REPLACE_FILE_WITH_ARGS,{callback:s,colon_separated_args:t,filename:e}),this.deferredPromises[s].value()}replaceFileWithArgsWithReplacementDac(e,t,s){let c=this.nextDeferID();return this.sendMessage(i.REPLACE_FILE_WITH_ARGS,{callback:c,colon_separated_args:t,dac_name:s,filename:e}),this.deferredPromises[c].value()}removeShred(e){let t=this.nextDeferID();return this.sendMessage(i.REMOVE_SHRED,{shred:e,callback:t}),this.deferredPromises[t].value()}isShredActive(e){let t=this.nextDeferID();return this.sendMessage(i.IS_SHRED_ACTIVE,{shred:e,callback:t}),this.deferredPromises[t].value()}signalEvent(e){this.sendMessage(i.SIGNAL_EVENT,{variable:e})}broadcastEvent(e){this.sendMessage(i.BROADCAST_EVENT,{variable:e})}listenForEventOnce(e,t){let s=this.eventCallbackCounter++;this.eventCallbacks[s]=t,this.sendMessage(i.LISTEN_FOR_EVENT_ONCE,{variable:e,callback:s})}startListeningForEvent(e,t){let s=this.eventCallbackCounter++;return this.eventCallbacks[s]=t,this.sendMessage(i.START_LISTENING_FOR_EVENT,{variable:e,callback:s}),s}stopListeningForEvent(e,t){this.sendMessage(i.STOP_LISTENING_FOR_EVENT,{variable:e,callback:t})}setInt(e,t){this.sendMessage(i.SET_INT,{variable:e,value:t})}getInt(e){let t=this.nextDeferID();return this.sendMessage(i.GET_INT,{variable:e,callback:t}),this.deferredPromises[t].value()}setFloat(e,t){this.sendMessage(i.SET_FLOAT,{variable:e,value:t})}getFloat(e){let t=this.nextDeferID();return this.sendMessage(i.GET_FLOAT,{variable:e,callback:t}),this.deferredPromises[t].value()}setString(e,t){this.sendMessage(i.SET_STRING,{variable:e,value:t})}getString(e){let t=this.nextDeferID();return this.sendMessage(i.GET_STRING,{variable:e,callback:t}),this.deferredPromises[t].value()}setIntArray(e,t){this.sendMessage(i.SET_INT_ARRAY,{variable:e,values:t})}getIntArray(e){let t=this.nextDeferID();return this.sendMessage(i.GET_INT_ARRAY,{variable:e,callback:t}),this.deferredPromises[t].value()}setIntArrayValue(e,t,s){this.sendMessage(i.SET_INT_ARRAY_VALUE,{variable:e,index:t,value:s})}getIntArrayValue(e,t){let s=this.nextDeferID();return this.sendMessage(i.GET_INT_ARRAY_VALUE,{variable:e,index:t,callback:s}),this.deferredPromises[s].value()}setAssociativeIntArrayValue(e,t,s){this.sendMessage(i.SET_ASSOCIATIVE_INT_ARRAY_VALUE,{variable:e,key:t,value:s})}getAssociativeIntArrayValue(e,t){let s=this.nextDeferID();return this.sendMessage(i.GET_ASSOCIATIVE_INT_ARRAY_VALUE,{variable:e,key:t,callback:s}),this.deferredPromises[s].value()}setFloatArray(e,t){this.sendMessage(i.SET_FLOAT_ARRAY,{variable:e,values:t})}getFloatArray(e){let t=this.nextDeferID();return this.sendMessage(i.GET_FLOAT_ARRAY,{variable:e,callback:t}),this.deferredPromises[t].value()}setFloatArrayValue(e,t,s){this.sendMessage(i.SET_FLOAT_ARRAY_VALUE,{variable:e,index:t,value:s})}getFloatArrayValue(e,t){let s=this.nextDeferID();return this.sendMessage(i.GET_FLOAT_ARRAY_VALUE,{variable:e,index:t,callback:s}),this.deferredPromises[s].value()}setAssociativeFloatArrayValue(e,t,s){this.sendMessage(i.SET_ASSOCIATIVE_FLOAT_ARRAY_VALUE,{variable:e,key:t,value:s})}getAssociativeFloatArrayValue(e,t){let s=this.nextDeferID();return this.sendMessage(i.GET_ASSOCIATIVE_FLOAT_ARRAY_VALUE,{variable:e,key:t,callback:s}),this.deferredPromises[s].value()}setParamInt(e,t){this.sendMessage(i.SET_PARAM_INT,{name:e,value:t})}getParamInt(e){let t=this.nextDeferID();return this.sendMessage(i.GET_PARAM_INT,{name:e,callback:t}),this.deferredPromises[t].value()}setParamFloat(e,t){this.sendMessage(i.SET_PARAM_FLOAT,{name:e,value:t})}getParamFloat(e){let t=this.nextDeferID();return this.sendMessage(i.GET_PARAM_FLOAT,{name:e,callback:t}),this.deferredPromises[t].value()}setParamString(e,t){this.sendMessage(i.SET_PARAM_STRING,{name:e,value:t})}getParamString(e){let t=this.nextDeferID();return this.sendMessage(i.GET_PARAM_STRING,{name:e,callback:t}),this.deferredPromises[t].value()}now(){let e=this.nextDeferID();return this.sendMessage(i.GET_CHUCK_NOW,{callback:e}),this.deferredPromises[e].value()}clearChuckInstance(){this.sendMessage(i.CLEAR_INSTANCE)}clearGlobals(){this.sendMessage(i.CLEAR_GLOBALS)}chuckPrint(e){console.log(e)}sendMessage(e,t){let s=t?{type:e,...t}:{type:e};this.port.postMessage(s)}receiveMessage(e){switch(e.data.type){case r.INIT_DONE:this.isReady&&this.isReady.resolve&&this.isReady.resolve();break;case r.PRINT:this.chuckPrint(e.data.message);break;case r.EVENT:if(e.data.callback in this.eventCallbacks){let s=this.eventCallbacks[e.data.callback];s()}break;case r.INT:case r.FLOAT:case r.STRING:case r.INT_ARRAY:case r.FLOAT_ARRAY:if(e.data.callback in this.deferredPromises){let s=this.deferredPromises[e.data.callback];s.resolve&&s.resolve(e.data.result),delete this.deferredPromises[e.data.callback]}break;case r.NEW_SHRED:if(e.data.callback in this.deferredPromises){let s=this.deferredPromises[e.data.callback];e.data.shred>0?s.resolve&&s.resolve(e.data.shred):s.reject&&s.reject("Running code failed")}break;case r.REPLACED_SHRED:if(e.data.callback in this.deferredPromises){let s=this.deferredPromises[e.data.callback];e.data.newShred>0?s.resolve&&s.resolve({newShred:e.data.newShred,oldShred:e.data.oldShred}):s.reject&&s.reject("Replacing code failed")}break;case r.REMOVED_SHRED:if(e.data.callback in this.deferredPromises){let s=this.deferredPromises[e.data.callback];e.data.shred>0?s.resolve&&s.resolve(e.data.shred):s.reject&&s.reject("Removing code failed")}break;default:break}}};h.chuckID=1;h.chuginsToLoad=[];var y=`
public class HidMsg {
    int type;
    int deviceType;
    int cursorX;
    int cursorY;
    float deltaX;
    float deltaY;
    float scaledCursorX;
    float scaledCursorY;
    int which;
    int ascii;
    string key;

    // type 1 message
    function int isButtonDown() {
        return type == 1;
    }

    // type 2 message
    function int isButtonUp() {
        return type == 2;
    }

    // type 5 message
    function int isMouseMotion(){
        return type == 5;
    }

    // type 6 message
    function int isWheelMotion(){
        return type == 6;
    }

    function void _copy(HidMsg localMsg) {
        localMsg.type => type;
        localMsg.deviceType => deviceType;
        localMsg.cursorX => cursorX;
        localMsg.cursorY => cursorY;
        localMsg.deltaX => deltaX;
        localMsg.deltaY => deltaY;
        localMsg.scaledCursorX => scaledCursorX;
        localMsg.scaledCursorY => scaledCursorY;
        localMsg.which => which;
        localMsg.ascii => ascii;
        localMsg.key => key;
    }
}
`,I=`
global Event _kbHid;
global Event _mouseHid;
global int _type;
global int _mouseActive;
global int _kbdActive;

global int _cursorX;
global int _cursorY;
global float _deltaX;
global float _deltaY;
global float _scaledCursorX;
global float _scaledCursorY;

global int _ascii;
global int _which;
global string _key;

public class Hid extends Event {

    0 => int isMouseOpen;
    0 => int isKBDOpen;
    0 => int active;

    string deviceName; 
    int deviceType; // mouse = 2, keyboard = 3

    // HidMsg Queue
    HidMsg _hidMsgQueue[0];

    function string name() {
        return deviceName;
    }

    function int openMouse(int num) {
        if (num < 0) {
            false => active;
        } else {
            "virtualJS mouse/trackpad" => deviceName;
            2 => deviceType;
            true => active;
        }
        active => isMouseOpen => _mouseActive;
        spork ~ _mouseListener();
        return active;
    }

    function int openKeyboard(int num) {
        if (num < 0) {
            false => active;
        } else {
            "virtualJS keyboard" => deviceName;
            3 => deviceType;
            true => active;
        }
        active => isKBDOpen => _kbdActive;
        spork ~ _keyboardListener();
        return active;
    }

    // Pop the first HidMsg from the queue
    // Write it to msg and return 1
    function int recv(HidMsg msg) {
        // is empty
        if (_hidMsgQueue.size() <= 0) {
            return 0;
        }

        // pop the first HidMsg to msg, return true
        _hidMsgQueue[0] @=> HidMsg localMsg;
        msg._copy(localMsg);    
        _hidMsgQueue.popFront();
        return 1;
    }

    // Keyboard Hid Listener
    // Get variables from JS and write to the HidMsg 
    function void _keyboardListener() {
        HidMsg @ msg;
        while(true){
            new HidMsg @=> msg;
            deviceType => msg.deviceType;
            _kbHid => now;

            _type => msg.type;
            _which => msg.which;
            _ascii => msg.ascii;
            _key => msg.key;

            _hidMsgQueue << msg;
            this.broadcast();
        }
    }

    // Mouse Hid Listener
    // Get variables from JS and write to the HidMsg 
    function void _mouseListener() {
        HidMsg @ msg;
        while(true){
            new HidMsg @=> msg;
            deviceType => msg.deviceType;
            _mouseHid => now;

            _type => msg.type;
            _cursorX => msg.cursorX;
            _cursorY => msg.cursorY;
            _deltaX => msg.deltaX;
            _deltaY => msg.deltaY;
            _scaledCursorX => msg.scaledCursorX;
            _scaledCursorY => msg.scaledCursorY;
            _which => msg.which;

            _hidMsgQueue << msg;
            this.broadcast();
        }
    }
}
`;var n;(function(a){a[a.BUTTON_DOWN=1]="BUTTON_DOWN",a[a.BUTTON_UP=2]="BUTTON_UP",a[a.MOUSE_MOTION=5]="MOUSE_MOTION",a[a.WHEEL_MOTION=6]="WHEEL_MOTION"})(n||(n={}));var _=class a{constructor(e){this._mouseActive=!1,this._kbdActive=!1,this.theChuck=e,this.keymap=new Array(256).fill(!1),this.boundHandleMouseMove=this.handleMouseMove.bind(this),this.boundHandleMouseDown=this.handleMouseDown.bind(this),this.boundHandleMouseUp=this.handleMouseUp.bind(this),this.boundHandleMouseWheel=this.handleMouseWheel.bind(this),this.boundHandleKeyDown=this.handleKeyDown.bind(this),this.boundHandleKeyUp=this.handleKeyUp.bind(this)}static async init(e,t=!0,s=!0){let c=new a(e);return await c.theChuck.runCode(y),await c.theChuck.runCode(I),t&&c.enableMouse(),s&&c.enableKeyboard(),c}async kbdActive(){let e=await this.theChuck.getInt("_kbdActive");this._kbdActive=e==1}async mouseActive(){let e=await this.theChuck.getInt("_mouseActive");this._mouseActive=e==1}getMousePos(e){return{x:e.clientX,y:e.clientY}}enableMouse(){document.addEventListener("mousemove",this.boundHandleMouseMove),document.addEventListener("mousedown",this.boundHandleMouseDown),document.addEventListener("mouseup",this.boundHandleMouseUp),document.addEventListener("wheel",this.boundHandleMouseWheel),document.addEventListener("contextmenu",a.handleContextMenu)}disableMouse(){document.removeEventListener("mousemove",this.boundHandleMouseMove),document.removeEventListener("mousedown",this.boundHandleMouseDown),document.removeEventListener("mouseup",this.boundHandleMouseUp),document.removeEventListener("wheel",this.boundHandleMouseWheel),document.removeEventListener("contextmenu",a.handleContextMenu)}enableKeyboard(){document.addEventListener("keydown",this.boundHandleKeyDown),document.addEventListener("keyup",this.boundHandleKeyUp)}disableKeyboard(){document.removeEventListener("keydown",this.boundHandleKeyDown),document.removeEventListener("keyup",this.boundHandleKeyUp)}handleMouseMove(e){if(this.mouseActive(),this._mouseActive){let t=this.getMousePos(e);this.theChuck.setInt("_cursorX",t.x),this.theChuck.setInt("_cursorY",t.y),this.theChuck.setFloat("_deltaX",e.movementX),this.theChuck.setFloat("_deltaY",e.movementY),this.theChuck.setFloat("_scaledCursorX",t.x/document.documentElement.clientWidth),this.theChuck.setFloat("_scaledCursorY",t.y/document.documentElement.clientHeight),this.theChuck.setInt("_type",n.MOUSE_MOTION),this.theChuck.broadcastEvent("_mouseHid")}}handleMouseDown(e){this.mouseActive(),this._mouseActive&&(this.theChuck.setInt("_which",e.which),this.theChuck.setInt("_type",n.BUTTON_DOWN),this.theChuck.broadcastEvent("_mouseHid"))}handleMouseUp(e){this.mouseActive(),this._mouseActive&&(this.theChuck.setInt("_which",e.which),this.theChuck.setInt("_type",n.BUTTON_UP),this.theChuck.broadcastEvent("_mouseHid"))}handleMouseWheel(e){this.mouseActive(),this._mouseActive&&(this.theChuck.setFloat("_deltaX",p(e.deltaX,-1,1)),this.theChuck.setFloat("_deltaY",p(e.deltaY,-1,1)),this.theChuck.setInt("_type",n.WHEEL_MOTION),this.theChuck.broadcastEvent("_mouseHid"))}static handleContextMenu(e){e.preventDefault()}handleKeyDown(e){this.kbdActive(),this._kbdActive&&!this.keymap[e.keyCode]&&(this.keymap[e.keyCode]=!0,this.keyPressManager(e,!0))}handleKeyUp(e){this.kbdActive(),this._kbdActive&&(this.keymap[e.keyCode]=!1,this.keyPressManager(e,!1))}keyPressManager(e,t){this.theChuck.setString("_key",e.key),this.theChuck.setInt("_which",e.which),this.theChuck.setInt("_ascii",e.keyCode),this.theChuck.setInt("_type",t?n.BUTTON_DOWN:n.BUTTON_UP),this.theChuck.broadcastEvent("_kbHid")}};function p(a,e,t){return Math.min(Math.max(a,e),t)}var C=`
public class GyroMsg {
    float gyroX;
    float gyroY;
    float gyroZ;

    function float getGyroX() {
        return gyroX;
    }

    function float getGyroY() {
        return gyroY;
    }

    function float getGyroZ() {
        return gyroZ;
    }

    function void _copy(GyroMsg localMsg) {
        localMsg.gyroX => gyroX;
        localMsg.gyroY => gyroY;
        localMsg.gyroZ => gyroZ;
    }
}
`,R=`
global Event _gyroReading;
global int _gyroActive;

global float _gyroX;
global float _gyroY;
global float _gyroZ;

public class Gyro extends Event {

    0 => int isGyroOpen;
    0 => int active;

    string deviceName; 

    // GyroMsg Queue
    GyroMsg _gyroMsgQueue[0];

    function string name() {
        return deviceName;
    }

    function int openGyro(int num) {
        if (num < 0) {
            false => active;
        } else {
            "js DeviceOrientationEvent" => deviceName;
            true => active;
        }
        active => isGyroOpen => _gyroActive;
        spork ~ _gyroListener();
        return active;
    }


    // Pop the first GyroMsg from the queue
    // Write it to msg and return 1
    function int recv(GyroMsg msg) {
        // is empty
        if (_gyroMsgQueue.size() <= 0) {
            return 0;
        }

        // pop the first GyroMsg to msg, return true
        _gyroMsgQueue[0] @=> GyroMsg localMsg;
        msg._copy(localMsg);    
        _gyroMsgQueue.popFront();
        return 1;
    }

    // Gyro Listener
    // Get variables from JS and write to the GyroMsg 
    function void _gyroListener() {
        GyroMsg @ msg;
        while(true){
            new GyroMsg @=> msg;
            _gyroReading => now;

            _gyroX => msg.gyroX;
            _gyroY => msg.gyroY;
            _gyroZ => msg.gyroZ;

            _gyroMsgQueue << msg;
            this.broadcast();
        }
    }
}
`;var A=class a{constructor(e){this._gyroActive=!1,this.theChuck=e,this.boundHandleOrientation=this.handleOrientation.bind(this)}static async init(e,t=!0){let s=new a(e);return await s.theChuck.runCode(C),await s.theChuck.runCode(R),t&&s.enableGyro(),s}async gyroActive(){let e=await this.theChuck.getInt("_gyroActive");this._gyroActive=e==1}enableGyro(){window.addEventListener("deviceorientation",this.boundHandleOrientation)}disableGyro(){window.removeEventListener("deviceorientation",this.boundHandleOrientation)}handleOrientation(e){this.gyroActive(),this._gyroActive&&(this.theChuck.setFloat("_gyroX",e.alpha?e.alpha:0),this.theChuck.setFloat("_gyroY",e.beta?e.beta:0),this.theChuck.setFloat("_gyroZ",e.gamma?e.gamma:0),this.theChuck.broadcastEvent("_gyroReading"))}};var M=`
public class AccelMsg {
    float accelX;
    float accelY;
    float accelZ;

    function float getAccelX() {
        return accelX;
    }

    function float getAccelY() {
        return accelY;
    }

    function float getAccelZ() {
        return accelZ;
    }

    function void _copy(AccelMsg localMsg) {
        localMsg.accelX => accelX;
        localMsg.accelY => accelY;
        localMsg.accelZ => accelZ;
    }
}
`,D=`
global Event _accelReading;
global int _accelActive;

global float _accelX;
global float _accelY;
global float _accelZ;

public class Accel extends Event {

    0 => int isAccelOpen;
    0 => int active;

    string deviceName; 

    // AccelMsg Queue
    AccelMsg _accelMsgQueue[0];

    function string name() {
        return deviceName;
    }

    function int openAccel(int num) {
        if (num < 0) {
            false => active;
        } else {
            "js DeviceMotionEvent" => deviceName;
            true => active;
        }
        active => isAccelOpen => _accelActive;
        spork ~ _accelListener();
        return active;
    }


    // Pop the first AccelMsg from the queue
    // Write it to msg and return 1
    function int recv(AccelMsg msg) {
        // is empty
        if (_accelMsgQueue.size() <= 0) {
            return 0;
        }

        // pop the first AccelMsg to msg, return true
        _accelMsgQueue[0] @=> AccelMsg localMsg;
        msg._copy(localMsg);    
        _accelMsgQueue.popFront();
        return 1;
    }

    // Accel Listener
    // Get variables from JS and write to the AccelMsg 
    function void _accelListener() {
        AccelMsg @ msg;
        while(true){
            new AccelMsg @=> msg;
            _accelReading => now;

            _accelX => msg.accelX;
            _accelY => msg.accelY;
            _accelZ => msg.accelZ;

            _accelMsgQueue << msg;
            this.broadcast();
        }
    }
}
`;var g=class a{constructor(e){this._accelActive=!1,this.theChuck=e,this.boundHandleMotion=this.handleMotion.bind(this)}static async init(e,t=!0){let s=new a(e);return await s.theChuck.runCode(M),await s.theChuck.runCode(D),t&&s.enableAccel(),s}async accelActive(){let e=await this.theChuck.getInt("_accelActive");this._accelActive=e==1}enableAccel(){window.addEventListener("devicemotion",this.boundHandleMotion)}disableAccel(){window.removeEventListener("devicemotion",this.boundHandleMotion)}handleMotion(e){this.accelActive(),this._accelActive&&e.acceleration!==null&&(this.theChuck.setFloat("_accelX",e.acceleration.x?e.acceleration.x:0),this.theChuck.setFloat("_accelY",e.acceleration.y?e.acceleration.y:0),this.theChuck.setFloat("_accelZ",e.acceleration.z?e.acceleration.z:0),this.theChuck.broadcastEvent("_accelReading"))}};export{g as Accel,h as Chuck,d as DeferredPromise,A as Gyro,_ as HID};
