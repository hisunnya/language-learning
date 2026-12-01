"""题库工作台：三个标签页（当前题库 / 新建题库 / 离线测试）、新建题库的三步、首页只选题库和玩。"""
from __future__ import annotations

import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
NODE = shutil.which("node") or shutil.which("nodejs")
HTML = (WEB / "bank.html").read_text(encoding="utf-8")
CODE = (WEB / "js" / "page-bank.js").read_text(encoding="utf-8")


class TestStructure(unittest.TestCase):
    def test_four_tabs_with_matching_panels_and_aria(self):
        for name, label in (("Banks", "当前题库"), ("Trial", "游戏试玩"),
                            ("New", "新建题库"), ("Offline", "下载离线版")):
            self.assertRegex(HTML, r'<button type="button" class="tab[^"]*" role="tab" id="tab%s"[^>]*aria-controls="panel%s"' % (name, name))
            self.assertRegex(HTML, r'<section id="panel%s" role="tabpanel" aria-labelledby="tab%s"' % (name, name))
            self.assertIn(label, HTML)
        self.assertEqual(HTML.count('role="tablist"'), 1)
        self.assertEqual(len(re.findall(r'role="tabpanel"', HTML)), 4)
        self.assertEqual(len(re.findall(r'aria-selected="true"', HTML)), 1, "一开始只有一个标签页选中")

    def test_the_tab_is_in_the_url_so_it_can_be_bookmarked_and_the_back_key_works(self):
        for needle in ("tabFromHash", "replaceState", "'hashchange'", "ArrowRight"):
            self.assertIn(needle, CODE)

    def test_new_bank_has_four_steps_in_order_each_with_a_band_and_a_bilingual_label(self):
        order = [HTML.index('data-step="%d"' % n) for n in (1, 2, 3, 4)]
        self.assertEqual(order, sorted(order))
        for n in (1, 2, 3, 4):
            self.assertRegex(HTML, r'<span class="step-no" data-module-zh="Step %d" data-module-en="Step %d">Step %d</span>' % (n, n, n))
        self.assertIn('class="step optional" data-step="4"', HTML, "第 4 步（开放给谁）是可选的")
        css = (WEB / "css" / "auth.css").read_text(encoding="utf-8")
        for needle in (".step-band", ".step-no", ".step.optional", ".item.flash"):
            self.assertIn(needle, css)
        self.assertNotRegex(css[css.index(".step {"):css.index(".item.flash")], r"#[0-9a-fA-F]{3,6}\b", "步骤色块用配色变量，不写死颜色")

    def test_there_is_one_way_to_choose_the_source_and_the_old_duplicates_are_gone(self):
        self.assertEqual(len(re.findall(r'name="source"', HTML)), 3)
        for gone in ('id="sourceSel"', 'id="btnUpload"', 'id="btnOffline"', "bank_useMat"):
            self.assertNotIn(gone, HTML + CODE, gone)
        self.assertIn('id="btnQuick"', HTML)                      # 快速上传并生成先留着
        self.assertIn('id="btnMake"', HTML)

    def test_only_two_places_create_banks_and_offline_export_is_not_one_of_them(self):
        self.assertEqual(len(re.findall(r"API\.post\('/api/banks',", CODE)), 2, "只有 make() 和 quick() 会新建题库")
        body = CODE[CODE.index("function makeOffline("):CODE.index("/* ---------------- 新建题库：Step 1")]
        self.assertIn("'/offline'", body)
        self.assertNotIn("'/api/banks',", body)

    def test_after_creating_the_page_goes_to_the_banks_tab_and_reminds_about_tags(self):
        body = CODE[CODE.index("function afterMade("):CODE.index("function make()")]
        for needle in ("highlight[b.id] = true", "noTags", "showTab('banks')", "scrollIntoView"):
            self.assertIn(needle, body)
        self.assertIn("bank_noTagsNotice", CODE)

    def test_the_home_page_only_picks_and_plays_and_links_teachers_to_the_workbench(self):
        home = (WEB / "js" / "page-home.js").read_text(encoding="utf-8")
        for gone in ("API.post", "API.del", "Selector", "editField", "editRelease"):
            self.assertNotIn(gone, home, gone)
        index = (WEB / "index.html").read_text(encoding="utf-8")
        self.assertIn('href="/word-puzzle/bank.html#banks"', index)
        for gone in ("selector.js", "release-presets.js"):
            self.assertNotIn(gone, index)

    def test_the_bank_list_can_be_filtered_by_game_type(self):
        """题库多了以后要能按玩法筛：筛选条在列表上面，点一下就只留这种玩法的题库。"""
        self.assertIn('id="typeFilter"', HTML)
        self.assertRegex(CODE, r"function renderTypeFilter\(\)")
        self.assertIn("typeFilter = el.getAttribute('data-type')", CODE)
        self.assertIn("if (typeFilter && typeOf(b) !== typeFilter) return false;", CODE)

    def test_every_bank_row_shows_which_game_it_is(self):
        """每一行都要标出题型，否则老师分不清哪个是配对、哪个是拼写。"""
        self.assertIn("src += ' <span class=\"pill type\">' + esc(typeName(type)) + '</span>';", CODE)
        self.assertNotIn("if (type !== 'match') src +=", CODE, "中英配对也要标出来")

    def test_the_trial_tab_picks_a_game_type_first_then_a_word_bank(self):
        """试玩单独一个标签页：先选玩法，再选题库；读音练习只有中英配对有。"""
        self.assertIn('id="panelTrial"', HTML)
        self.assertIn('id="trialTypes"', HTML)
        self.assertIn('id="trialList"', HTML)
        self.assertIn("function renderTrial()", CODE)
        self.assertIn("var shown = banks.filter(function (b) { return typeOf(b) === trialType; });", CODE)
        self.assertIn("t('bank_trialStart')", CODE)
        self.assertIn("t('bank_practice')", CODE)

    def test_the_new_bank_wizard_asks_for_the_game_first(self):
        """新建题库第一步就是选玩法；新题型的题目来自 Word 文件，词表那套不适用。"""
        self.assertIn('name="gameType"', HTML)
        for game in ("match", "spell", "order", "verb"):
            self.assertIn('name="gameType" value="%s"' % game, HTML)
        self.assertIn('id="srcItems"', HTML)
        self.assertIn('id="itemsInput"', HTML)
        self.assertIn('id="itemTitle"', HTML)
        self.assertRegex(CODE, r"function onGameTypeChange\(\)")
        self.assertIn("API.upload('/api/item-banks', fd)", CODE)

    def test_the_offline_export_is_only_in_its_own_tab(self):
        """题库行上不再有「离线页」按钮：导出在「下载离线版」专栏里选题库，别的地方只有一个入口。"""
        self.assertNotIn("data-offline", CODE, "题库行上不该再有导出按钮")
        self.assertNotIn("bank_toOffline", CODE + (WEB / "js" / "i18n-lexica.js").read_text(encoding="utf-8"))
        self.assertIn('id="offBank"', HTML)
        self.assertIn('id="btnOfflineMake"', HTML)
        self.assertIn("function fillOfflineSelect()", CODE)

    def test_the_upload_panel_sits_inside_its_own_option(self):
        """「上传新词表」的内容和这个选项在同一个框里：文件选择、模板下载都跟着选项走。"""
        upload = HTML.index('name="source" value="upload"')
        panel = HTML.index('id="srcUpload"')
        material = HTML.index('name="source" value="material"')
        self.assertLess(upload, panel, "上传面板要跟着「上传新词表」这个选项")
        self.assertLess(panel, material, "上传面板不能在下一个选项后面")
        self.assertIn('class="choice choice-panel"', HTML)
        self.assertIn('class="choice-head"', HTML)
        css = (WEB / "css" / "auth.css").read_text(encoding="utf-8")
        self.assertIn(".choice-panel .src-box", css)
        self.assertIn(".choice-head", css)

    def test_hiding_a_choice_really_hides_it(self):
        """.choice 和 .source-choice 自己定了 display，会盖掉 hidden 属性：样式里要有 [hidden] 兜底。"""
        css = (WEB / "css" / "auth.css").read_text(encoding="utf-8")
        self.assertRegex(css, r"\.choice\[hidden\]")
        self.assertRegex(css, r"\.source-choice\[hidden\]")

    def test_the_word_list_sources_are_hidden_for_the_new_game_types(self):
        """新题型的题目来自 Word 文件，词表那三个来源对它们没有意义。"""
        self.assertIn("id=\"sourceBox\"", HTML)
        self.assertIn("$('sourceBox').hidden = items;", CODE)

    def test_the_login_message_says_user_not_student_number(self):
        """学生用学号、老师用工号，登录框上写的是「用户名」，报错也要说「用户」。"""
        auth = (ROOT / "server" / "auth.py").read_text(encoding="utf-8")
        self.assertIn("用户或密码不对", auth)
        self.assertNotIn("学号或密码不对", auth)
        ui = (WEB / "js" / "auth-ui.js").read_text(encoding="utf-8")
        self.assertIn("用户或密码不对", ui)
        self.assertNotIn("学号或密码不对", ui)

    def test_the_extracted_panels_are_loaded_by_the_workbench_only(self):
        self.assertIn("js/bank-panels.js", HTML)
        self.assertNotIn("bank-panels.js", (WEB / "index.html").read_text(encoding="utf-8"))


class TestTeacherLandingPage(unittest.TestCase):
    """老师登录后没有「首页」：首页和题库工作台内容重复，工作台就是首页。学生和家庭版里没登录的访客仍然用首页。"""

    def read(self, name):
        return (WEB / name).read_text(encoding="utf-8")

    def test_the_home_page_redirects_a_logged_in_teacher_before_painting(self):
        html = self.read("index.html")
        self.assertIn('<body data-page="home">', html)
        head = html[:html.index("</head>")]
        self.assertIn("sessionStorage.getItem('wp_teacher')==='1'", head)
        self.assertIn("/word-puzzle/bank.html#banks", head)
        self.assertLess(html.index("wp_teacher"), html.index('rel="stylesheet"'), "要在样式表之前")

    def test_login_lands_teachers_on_the_workbench(self):
        self.assertIn("AuthUI.landing(res.user)", self.read("js/page-login.js"))
        ui = self.read("js/auth-ui.js")
        self.assertIn("landing: landing", ui)
        self.assertIn("location.replace(workbench())", ui)

    def test_the_teacher_only_pages_have_no_home_link(self):
        for page in ("bank.html", "admin.html", "visits.html"):
            self.assertNotIn('<a href="/word-puzzle/" data-module-zh="首页"', self.read(page), page)

    def test_the_other_pages_hide_it_for_teachers_only(self):
        ui = self.read("js/auth-ui.js")
        self.assertIn("function hideHomeLink()", ui)
        self.assertIn("if (isStaffRole(user.role)) { hideHomeLink(); addNavLinks(user.role === 'admin'); }", ui)
        for page in ("stats.html", "index.html"):
            self.assertIn('href="/word-puzzle/" ', self.read(page).replace('class="active" ', ""), page + "：学生和访客仍然有首页链接")


class TestHeaderAndEnglishWording(unittest.TestCase):
    def test_account_link_is_highlighted_only_on_the_account_page(self):
        ui = (WEB / "js" / "auth-ui.js").read_text(encoding="utf-8")
        self.assertIn("location.pathname.slice(-10) === 'admin.html'", ui)
        self.assertNotIn("getAttribute('data-auth') === 'admin') link.className", ui, "题库工作台也是 data-auth=admin，不能拿它判断")

    def test_the_english_brand_does_not_repeat_itself_and_the_tagline_is_short(self):
        css = (ROOT.parent / "hub" / "shared" / "module-header.css").read_text(encoding="utf-8")
        self.assertIn('html[lang="en"] .portal-brand-copy em { display: none; }', css)
        for page in WEB.glob("*.html"):
            self.assertNotIn("English vocabulary practice", page.read_text(encoding="utf-8"), page.name)

    def test_english_never_calls_a_question_bank_just_a_bank(self):
        """题库的英文是 word bank：单独一个 bank 容易被读成银行。"""
        pattern = re.compile(r"(?<![Ww]ord )(?<![Ww]ord-)\b[Bb]anks?\b")
        problems = []
        for page in WEB.glob("*.html"):
            for value in re.findall(r'data-module-en="([^"]*)"', page.read_text(encoding="utf-8")):
                if pattern.search(value):
                    problems.append("%s: %s" % (page.name, value[:50]))
        text = (WEB / "js" / "i18n-lexica.js").read_text(encoding="utf-8")
        en = text[text.index("}, {"):]
        for key, value in re.findall(r"    ([a-zA-Z_0-9]+): '((?:[^'\\]|\\.)*)',\n", en):
            if pattern.search(value):
                problems.append("%s: %s" % (key, value[:50]))
        self.assertEqual(problems, [])


class TestHomeGroupsAndRecent(unittest.TestCase):
    def read(self, name):
        return (WEB / name).read_text(encoding="utf-8")

    def test_each_book_is_its_own_block_and_other_is_grey(self):
        home = self.read("js/page-home.js")
        self.assertIn("'<section class=\"bank-group' + (g.name ? '' : ' other') + '\">'", home)
        self.assertIn("home_groupCount", home)
        css = self.read("css/auth.css")
        for needle in (".bank-group {", ".bank-group-head {", ".bank-group.other .bank-group-head", ".recent-card"):
            self.assertIn(needle, css)
        block = css[css.index(".bank-group {"):css.index(".recent-card .list")]
        self.assertNotRegex(block, r"#[0-9a-fA-F]{3,6}\b", "色块用配色变量，不写死颜色")

    def test_playing_a_bank_records_it_and_home_shows_it(self):
        play = self.read("js/page-play.js")
        self.assertIn("API.post('/api/recent', { bank_id: bank.id })", play)           # 登录的记在服务器上，换设备也看得到
        self.assertIn("WPRecent.add(localStorage, WPRecent.userKey(AuthUI.info()), bank.id, Date.now())", play)    # 访客记在这台设备上
        html = self.read("play.html")
        self.assertLess(html.index("js/recent.js"), html.index("js/page-play.js"))
        index = self.read("index.html")
        self.assertIn('id="recentCard"', index)
        self.assertLess(index.index('id="bankList"'), index.index('id="recentCard"'), "最近玩过放在题库列表下面（2026-11-21 改）")
        self.assertLess(index.index("js/recent.js"), index.index("js/page-home.js"))
        home = self.read("js/page-home.js")
        self.assertIn("API.get('/api/recent?limit=4')", home)
        self.assertIn("WPRecent.list(localStorage, WPRecent.userKey(AuthUI.info()), banks, 4)", home)      # 访客、或服务器取不到时

    def test_the_offline_page_does_not_use_it(self):
        self.assertNotIn("recent.js", (ROOT / "server" / "offline.py").read_text(encoding="utf-8"))


@unittest.skipUnless(NODE, "本机没有 node，跳过题库工作台的行为测试")
class TestBehaviour(unittest.TestCase):
    def test_behaviour(self):
        proc = subprocess.run([NODE, str(ROOT / "tests" / "js" / "bank_workbench.test.js")], capture_output=True, text=True, timeout=60)
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("项通过", proc.stdout)

    def test_recent_banks(self):
        proc = subprocess.run([NODE, str(ROOT / "tests" / "js" / "recent.test.js")], capture_output=True, text=True, timeout=60)
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn("项通过", proc.stdout)


if __name__ == "__main__":
    unittest.main()
