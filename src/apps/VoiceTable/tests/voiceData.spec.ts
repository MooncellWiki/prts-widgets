import { describe, expect, it } from "vitest";

import { readVoiceData } from "@/apps/VoiceTable/data";

describe("readVoiceData", () => {
  it("读出语音条目、语种次序和覆盖路径，丢掉没填的模板参数", () => {
    const root = document.createElement("div");
    root.dataset.voiceBase = "日语:voice/char,中文:voice_cn/char";
    root.dataset.overrideVoiceBase = "日语:1:voice/skin,{{{覆盖路径}}}";
    root.innerHTML = `
      <div class="voice-data-item" data-title="任命助理" data-voice-index="1" data-voice-filename="CN_001.wav"
           data-direct-links="日语:https://a.example/x.wav" data-place-type="HOME">
        <div data-kind-name="中文">你好</div><div data-kind-name="日文">こんにちは</div><div>忽略</div>
      </div>
      <div class="voice-data-item" data-title="交谈"><div data-kind-name="英文">Hi</div></div>`;

    expect(readVoiceData(root)).toEqual({
      voiceBase: [
        { lang: "日语", path: "voice/char" },
        { lang: "中文", path: "voice_cn/char" },
      ],
      overrideVoiceBase: [{ lang: "日语", mode: 1, path: "voice/skin" }],
      langArr: ["中文", "日文", "英文"],
      voiceData: [
        {
          title: "任命助理",
          index: "1",
          fileName: "cn_001.wav",
          directLinks: { 日语: "https://a.example/x.wav" },
          cond: undefined,
          detail: { 中文: "你好", 日文: "こんにちは" },
          placeType: "HOME",
        },
        {
          title: "交谈",
          index: undefined,
          fileName: undefined,
          directLinks: {},
          cond: undefined,
          detail: { 英文: "Hi" },
          placeType: undefined,
        },
      ],
    });
  });
});
