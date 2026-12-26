import { describe, expect, it } from "vitest";

import {
  charAvatar,
  charAvatarFallback,
  equip,
  portrait,
  professionBadge,
  professionLine,
  resolveDoctorAvatar,
  skill,
  specialized,
} from "../src/widgets/ArkSign/getUrl";

describe("ArkSign getUrl", () => {
  it("lowercases typeIcon to match torappu file names", () => {
    expect(equip("WAH-Y")).toBe(
      "https://torappu.prts.wiki/assets/uniequip_direction/wah-y.png",
    );
    expect(equip("dec-X")).toBe(
      "https://torappu.prts.wiki/assets/uniequip_direction/dec-x.png",
    );
  });

  it("drops #1 suffix for default outfit avatars while keeping it on portraits and @ skins", () => {
    expect(charAvatar("char_1028_texas2#1")).toBe(
      "https://torappu.prts.wiki/assets/char_avatar/char_1028_texas2.png",
    );
    expect(charAvatar("char_1028_texas2#2")).toBe(
      "https://torappu.prts.wiki/assets/char_avatar/char_1028_texas2_2.png",
    );
    expect(charAvatar("char_4064_mlynar@epoque#28")).toBe(
      "https://torappu.prts.wiki/assets/char_avatar/char_4064_mlynar_epoque%2328.png",
    );
    expect(charAvatar("char_002_amiya@winter#1")).toBe(
      "https://torappu.prts.wiki/assets/char_avatar/char_002_amiya_winter%231.png",
    );
    expect(portrait("char_1028_texas2#1")).toBe(
      "https://torappu.prts.wiki/assets/char_portrait/char_1028_texas2_1.png",
    );
    expect(portrait("char_4064_mlynar@epoque#28")).toBe(
      "https://torappu.prts.wiki/assets/char_portrait/char_4064_mlynar_epoque%2328.png",
    );
  });

  it("returns MediaWiki fallback only for default outfits and never for @ skins", () => {
    expect(charAvatarFallback("char_1028_texas2#1", "缄默德克萨斯")).toContain(
      "头像_缄默德克萨斯.png",
    );
    expect(charAvatarFallback("char_1028_texas2#2", "缄默德克萨斯")).toContain(
      "头像_缄默德克萨斯_2.png",
    );
    expect(
      charAvatarFallback("char_4064_mlynar@epoque#28", "玛恩纳"),
    ).toBeUndefined();
    expect(charAvatarFallback("char_1028_texas2#1")).toBeUndefined();
  });

  it("resolves doctor avatar for ICON, operator skin, and empty fallback", () => {
    expect(resolveDoctorAvatar({ type: "ICON", id: "avatar_def_01" })).toBe(
      "https://torappu.prts.wiki/assets/player_avatar/avatar_def_01.png",
    );
    expect(
      resolveDoctorAvatar({ type: "ASSISTANT", id: "char_1028_texas2#1" }),
    ).toBe("https://torappu.prts.wiki/assets/char_avatar/char_1028_texas2.png");
    expect(resolveDoctorAvatar({ type: "ICON", id: "" })).toBe(
      "https://torappu.prts.wiki/assets/player_avatar/avatar_def_01.png",
    );
  });

  it("maps shared public skill icons and falls back when empty", () => {
    expect(skill("skchr_stward_1")).toBe(
      "https://torappu.prts.wiki/assets/skill_icon/skill_icon_skcom_powerstrike[1].png",
    );
    expect(skill("skchr_luton_1")).toBe(
      "https://torappu.prts.wiki/assets/skill_icon/skill_icon_skcom_powerstrike[2].png",
    );
    expect(skill("skchr_snhunt_1")).toBe(
      "https://torappu.prts.wiki/assets/skill_icon/skill_icon_skcom_powerstrike[2].png",
    );
    expect(skill("skchr_svrash_1")).toBe(
      "https://torappu.prts.wiki/assets/skill_icon/skill_icon_skcom_powerstrike[3].png",
    );
    expect(skill("skchr_vigna_1")).toBe(
      "https://torappu.prts.wiki/assets/skill_icon/skill_icon_skcom_atk_up[2].png",
    );
    expect(skill("skchr_texas2_3")).toBe(
      "https://torappu.prts.wiki/assets/skill_icon/skill_icon_skchr_texas2_3.png",
    );
    expect(skill("")).toBe(
      "https://static.prts.wiki/charinfo/img/skland/skill_icon_none.png",
    );
  });

  it("handles missing skill gracefully in specialized()", () => {
    expect(
      specialized(
        [{ id: "skchr_texas2_3", specializeLevel: 3 }],
        "skchr_texas2_3",
      ),
    ).toBe(
      "https://torappu.prts.wiki/assets/specialized_icon/specialized_tiny_3.png",
    );
    expect(specialized([], "missing_skill")).toBe(
      "https://torappu.prts.wiki/assets/specialized_icon/specialized_tiny_0.png",
    );
  });

  it("builds profession line and badge icon URLs, returning undefined for unknown professions", () => {
    expect(professionLine("PIONEER")).toBe(
      "https://torappu.prts.wiki/assets/profession_icon/icon_profession_pioneer.png",
    );
    expect(professionBadge("PIONEER")).toContain("图标_职业_先锋.png");
    expect(professionBadge("FUTURE_CLASS")).toBeUndefined();
  });
});
