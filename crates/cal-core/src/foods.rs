//! Approximate values per 100 g of edible portion. Prepared dishes include
//! typical cooking oil and seasonings. Serving sizes are editable defaults.

use crate::BuiltinFood;

macro_rules! foods {
    ($($id:literal, $name:literal, $aliases:literal, $category:literal, $unit:literal,
        $grams:literal, $kcal:literal, $protein:literal, $carbs:literal, $fat:literal;)*) => {
        &[$(BuiltinFood {
            id: $id,
            name: $name,
            aliases: $aliases,
            category: $category,
            unit_label: $unit,
            default_grams: $grams as f64,
            kcal_per_100g: $kcal as f64,
            protein_per_100g: $protein as f64,
            carbs_per_100g: $carbs as f64,
            fat_per_100g: $fat as f64,
        }),*]
    };
}

// ID, name, aliases (pinyin, initials, keywords), category, unit,
// serving grams, kcal, protein, carbs, fat.
pub static BUILTIN_FOODS: &[BuiltinFood] = foods! {
    // 主食
    "mi_fan", "米饭", "mifan mf 白米饭 大米饭", "主食", "碗", 150, 116, 2.6, 25.9, 0.3;
    "cao_mi_fan", "糙米饭", "caomifan cmf 糙米", "主食", "碗", 150, 112, 2.3, 23.5, 0.8;
    "za_liang_fan", "杂粮饭", "zaliangfan zlf 五谷饭", "主食", "碗", 150, 121, 3.4, 24.6, 1.1;
    "hei_mi_fan", "黑米饭", "heimifan hmf 糙黑米饭", "主食", "碗", 150, 120, 3, 25, 0.9;
    "zi_mi_fan", "紫米饭", "zimifan zmf 黑米饭 杂粮紫米饭", "主食", "小碗", 200, 120, 3, 25, 0.9;
    "nuo_mi_fan", "糯米饭", "nuomifan nmf 江米饭", "主食", "碗", 150, 135, 2.7, 30.5, 0.4;
    "bai_zhou", "白粥", "baizhou bz 稀饭 大米粥", "主食", "碗", 250, 46, 1.1, 9.9, 0.3;
    "xiao_mi_zhou", "小米粥", "xiaomizhou xmz 小米稀饭", "主食", "碗", 250, 46, 1.4, 8.4, 0.7;
    "pi_dan_shou_rou_zhou", "皮蛋瘦肉粥", "pidanshourouzhou pdsrz 皮蛋粥", "主食", "碗", 300, 64, 3.4, 8.5, 1.8;
    "ba_bao_zhou", "八宝粥", "babaozhou bbz 腊八粥", "主食", "碗", 250, 83, 2.2, 16.8, 0.8;
    "yan_mai_pian", "燕麦片", "yanmaipian ymp 即食燕麦 干麦片", "主食", "份", 40, 377, 13.2, 66.3, 6.7;
    "man_tou", "馒头", "mantou mt 白馒头", "主食", "个", 100, 223, 7, 47, 1.1;
    "hua_juan", "花卷", "huajuan hj 葱花卷", "主食", "个", 80, 211, 6.4, 42, 2;
    "rou_bao_zi", "肉包子", "roubaozi rbz 鲜肉包 大肉包", "主食", "个", 100, 227, 9, 30, 8;
    "cai_bao_zi", "菜包子", "caibaozi cbz 素菜包", "主食", "个", 90, 181, 5.8, 30, 4.1;
    "xiao_long_bao", "小笼包", "xiaolongbao xlb 小笼馒头", "主食", "个", 30, 235, 9, 25, 11;
    "shao_mai", "烧卖", "shaomai sm 烧麦 糯米烧卖", "主食", "个", 50, 215, 5.1, 36, 5.6;
    "you_tiao", "油条", "youtiao yt 油炸鬼", "主食", "根", 55, 388, 6.9, 51, 17.6;
    "quan_mai_mian_bao", "全麦面包", "quanmaimianbao qmmb 全麦吐司", "主食", "片", 35, 246, 9, 44, 3.5;
    "bai_tu_si", "白吐司", "baitusi bts 白面包", "主食", "片", 35, 266, 8.5, 49, 3.4;
    "bei_guo", "贝果", "beiguo bg bagel", "主食", "个", 95, 255, 10, 50, 1.5;
    "cong_you_bing", "葱油饼", "congyoubing cyb 葱花饼", "主食", "张", 100, 307, 7.9, 45, 10.5;
    "shou_zhua_bing", "手抓饼", "shouzhuabing szb 千层饼", "主食", "张", 100, 315, 6.5, 43, 13;
    "jian_bing_guo_zi", "煎饼果子", "jianbingguozi jbgz 煎饼馃子", "主食", "套", 220, 221, 7.6, 28, 8.7;
    "yu_mi", "玉米", "yumi ym 甜玉米 苞米", "主食", "根", 150, 112, 4, 22.8, 1.2;
    "hong_shu", "红薯", "hongshu hs 地瓜 番薯 烤红薯", "主食", "个", 150, 86, 1.6, 20.1, 0.1;
    "zi_shu", "紫薯", "zishu zs 紫地瓜", "主食", "个", 120, 106, 1.8, 24, 0.3;
    "zheng_tu_dou", "蒸土豆", "zhengtudou ztd 马铃薯", "主食", "个", 150, 81, 2.1, 17.8, 0.2;
    "zheng_shan_yao", "蒸山药", "zhengshanyao zsy 淮山", "主食", "份", 120, 57, 1.9, 12.4, 0.2;
    "zheng_yu_tou", "蒸芋头", "zhengyutou zyt 芋艿", "主食", "个", 80, 81, 2.2, 18.1, 0.2;
    "shui_zhu_mian_tiao", "水煮面条", "shuizhumiantiao szmt 白面条 熟面条", "主食", "碗", 200, 110, 3.9, 23, 0.4;
    "qiao_mai_mian", "荞麦面", "qiaomaimian qmm 熟荞麦面", "主食", "碗", 200, 105, 5.1, 21, 0.1;
    "niu_rou_mian", "牛肉面", "niuroumian nrm 兰州拉面", "主食", "碗", 450, 109, 5.7, 14, 3.4;
    "re_gan_mian", "热干面", "reganmian rgm 武汉热干面", "主食", "碗", 250, 218, 7.3, 29, 8.1;
    "zha_jiang_mian", "炸酱面", "zhajiangmian zjm 杂酱面", "主食", "碗", 300, 173, 6.8, 23.8, 5.6;
    "chao_he_fen", "炒河粉", "chaohefen chf 干炒牛河", "主食", "盘", 300, 186, 5.2, 27.1, 6.2;
    "gui_lin_mi_fen", "桂林米粉", "guilinmifen glmf 卤粉", "主食", "碗", 300, 144, 5.3, 22, 3.8;
    "chang_fen", "肠粉", "changfen cf 广东肠粉", "主食", "份", 200, 125, 3.4, 21, 3.1;
    "zhu_rou_shui_jiao", "猪肉水饺", "zhuroushuijiao zrsj 饺子 水饺", "主食", "个", 25, 218, 8.5, 24, 9.8;
    "hun_tun", "馄饨", "huntun ht 云吞 抄手", "主食", "个", 18, 160, 7, 21, 5.3;
    "dan_chao_fan", "蛋炒饭", "danchaofan dcf 鸡蛋炒饭", "主食", "盘", 250, 175, 5.8, 25.5, 5.5;

    // 蛋奶豆制品
    "ji_dan", "鸡蛋", "jidan jd 水煮蛋 煮鸡蛋 白煮蛋", "蛋奶豆制品", "个", 50, 144, 13.3, 2.8, 8.8;
    "dan_bai", "蛋白", "danbai db 鸡蛋清 蛋清", "蛋奶豆制品", "个", 33, 52, 10.9, 0.7, 0.2;
    "dan_huang", "蛋黄", "danhuang dh 鸡蛋黄", "蛋奶豆制品", "个", 17, 328, 15.2, 3.4, 28.2;
    "cha_ye_dan", "茶叶蛋", "chayedan cyd 卤鸡蛋", "蛋奶豆制品", "个", 50, 145, 13.1, 2.7, 9;
    "jian_ji_dan", "煎鸡蛋", "jianjidan jjd 荷包蛋 煎蛋", "蛋奶豆制品", "个", 55, 196, 13.6, 0.9, 15.3;
    "xian_ya_dan", "咸鸭蛋", "xianyadan xyd 咸蛋", "蛋奶豆制品", "个", 60, 190, 12.7, 6.3, 12.7;
    "pi_dan", "皮蛋", "pidan pd 松花蛋", "蛋奶豆制品", "个", 55, 171, 14.2, 4.5, 10.7;
    "an_chun_dan", "鹌鹑蛋", "anchundan acd 鸟蛋", "蛋奶豆制品", "个", 10, 160, 12.8, 2.1, 11.1;
    "chun_niu_nai", "纯牛奶", "chunniunai cnn 全脂牛奶 鲜奶 牛奶 niunai", "蛋奶豆制品", "杯", 250, 64, 3.3, 4.8, 3.5;
    "di_zhi_niu_nai", "低脂牛奶", "dizhiniunai dznn 低脂奶", "蛋奶豆制品", "杯", 250, 45, 3.4, 5, 1.2;
    "tuo_zhi_niu_nai", "脱脂牛奶", "tuozhiniunai tznn 脱脂奶 200ml", "蛋奶豆制品", "盒", 200, 34, 3.4, 5, 0.1;
    "yuan_wei_suan_nai", "原味酸奶", "yuanweisuannai ywsn 酸牛奶 酸奶 suannai", "蛋奶豆制品", "盒", 150, 86, 3, 12, 2.8;
    "wu_tang_suan_nai", "无糖酸奶", "wutangsuannai wtsn 无蔗糖酸奶", "蛋奶豆制品", "盒", 150, 62, 3.6, 4.8, 3.2;
    "xi_la_suan_nai", "希腊酸奶", "xilasuannai xlsn 高蛋白酸奶", "蛋奶豆制品", "盒", 120, 97, 9, 4, 5;
    "nai_lao_pian", "奶酪片", "nailaopian nlp 芝士片", "蛋奶豆制品", "片", 20, 310, 18, 6, 24;
    "wu_tang_dou_jiang", "无糖豆浆", "wutangdoujiang wtdj 豆浆 原味豆浆 doujiang", "蛋奶豆制品", "杯", 300, 31, 3, 1.3, 1.6;
    "tian_dou_jiang", "甜豆浆", "tiandoujiang tdj 加糖豆浆", "蛋奶豆制品", "杯", 300, 49, 2.8, 6.2, 1.5;
    "nen_dou_fu", "嫩豆腐", "nendoufu ndf 南豆腐 水豆腐", "蛋奶豆制品", "份", 150, 57, 6.2, 2.6, 2.5;
    "lao_dou_fu", "老豆腐", "laodoufu ldf 北豆腐 板豆腐", "蛋奶豆制品", "份", 150, 116, 12.2, 3, 6.4;
    "nei_zhi_dou_fu", "内酯豆腐", "neizhidoufu nzdf 盒装豆腐", "蛋奶豆制品", "盒", 300, 50, 5, 3, 2;
    "dou_fu_nao", "豆腐脑", "doufunao dfn 豆花", "蛋奶豆制品", "碗", 200, 44, 3.7, 3.1, 1.9;
    "dou_fu_gan", "豆腐干", "doufugan dfg 豆干 香干", "蛋奶豆制品", "片", 40, 140, 16.2, 5.8, 6.3;
    "dou_fu_pi", "豆腐皮", "doufupi dfp 千张 百叶", "蛋奶豆制品", "份", 80, 260, 24, 5.5, 16;
    "pao_fa_fu_zhu", "泡发腐竹", "paofafuzhu pffz 腐皮", "蛋奶豆制品", "份", 100, 157, 15.1, 7.1, 7.6;
    "mao_dou", "毛豆", "maodou md 青豆 水煮毛豆", "蛋奶豆制品", "份", 100, 131, 13.1, 10.5, 5;

    // 肉禽蛋海鲜
    "ji_xiong_rou", "鸡胸肉", "jixiongrou jxr 鸡胸 鸡脯肉 jixiong 水煮鸡胸肉", "肉禽蛋海鲜", "份", 120, 165, 31, 0, 3.6;
    "ji_tui_rou", "鸡腿肉", "jituirou jtr 去皮鸡腿", "肉禽蛋海鲜", "份", 100, 179, 24.8, 0, 8.2;
    "kao_ji_tui", "烤鸡腿", "kaojitui kjt 鸡腿", "肉禽蛋海鲜", "个", 120, 215, 24, 3, 12;
    "kao_ji_chi", "烤鸡翅", "kaojichi kjc 鸡中翅", "肉禽蛋海鲜", "个", 40, 240, 21, 3, 16;
    "bai_qie_ji", "白切鸡", "baiqieji bqj 白斩鸡", "肉禽蛋海鲜", "份", 120, 190, 23, 0, 11;
    "kao_ya", "烤鸭", "kaoya ky 北京烤鸭", "肉禽蛋海鲜", "份", 100, 337, 19, 0.4, 29;
    "ya_xiong_rou", "鸭胸肉", "yaxiongrou yxr 去皮鸭胸", "肉禽蛋海鲜", "份", 100, 140, 27, 0, 3.6;
    "zhu_shou_rou", "猪瘦肉", "zhushourou zsr 瘦猪肉", "肉禽蛋海鲜", "份", 100, 143, 20.3, 1.5, 6.2;
    "zhu_li_ji", "猪里脊", "zhuliji zlj 里脊肉", "肉禽蛋海鲜", "份", 100, 155, 20.2, 0.7, 7.9;
    "wu_hua_rou", "五花肉", "wuhuarou whr 猪腩肉", "肉禽蛋海鲜", "份", 80, 395, 13, 0, 38;
    "zhu_pai_gu", "猪排骨", "zhupaigu zpg 排骨", "肉禽蛋海鲜", "份", 100, 264, 18.3, 1.7, 20.4;
    "zhu_gan", "猪肝", "zhugan zg 肝片", "肉禽蛋海鲜", "份", 80, 129, 19.3, 5, 3.5;
    "huo_tui_chang", "火腿肠", "huotuichang htc 香肠", "肉禽蛋海鲜", "根", 50, 212, 14, 15, 10.4;
    "niu_rou", "牛肉", "niurou nr 瘦牛肉", "肉禽蛋海鲜", "份", 100, 125, 20.2, 2, 4.2;
    "jiang_niu_rou", "酱牛肉", "jiangniurou jnr 卤牛肉 牛腱子", "肉禽蛋海鲜", "份", 100, 170, 31.4, 3.2, 3.8;
    "niu_pai", "牛排", "niupai np 西冷牛排", "肉禽蛋海鲜", "块", 150, 217, 26, 0, 12.6;
    "fei_niu_juan", "肥牛卷", "feiniujuan fnj 火锅肥牛", "肉禽蛋海鲜", "份", 100, 298, 16, 0, 26;
    "yang_rou", "羊肉", "yangrou yr 瘦羊肉", "肉禽蛋海鲜", "份", 100, 203, 19, 0, 14;
    "yang_rou_chuan", "羊肉串", "yangrouchuan yrc 烤羊肉", "肉禽蛋海鲜", "串", 35, 257, 19, 2.5, 19;
    "san_wen_yu", "三文鱼", "sanwenyu swy 鲑鱼 刺身", "肉禽蛋海鲜", "份", 100, 208, 20.4, 0, 13.4;
    "xue_yu", "鳕鱼", "xueyu xy 鳕鱼柳", "肉禽蛋海鲜", "份", 100, 82, 17.8, 0, 0.7;
    "lu_yu", "鲈鱼", "luyu ly 海鲈鱼", "肉禽蛋海鲜", "份", 120, 105, 18.6, 0, 3.4;
    "cao_yu", "草鱼", "caoyu cy 鲩鱼", "肉禽蛋海鲜", "份", 100, 113, 16.6, 0, 5.2;
    "dai_yu", "带鱼", "daiyu dy 刀鱼", "肉禽蛋海鲜", "份", 100, 127, 17.7, 3.1, 4.9;
    "jin_qiang_yu_guan_tou", "金枪鱼罐头", "jinqiangyuguantou jqygt 水浸吞拿鱼", "肉禽蛋海鲜", "罐", 100, 116, 25.5, 0, 0.8;
    "xia_ren", "虾仁", "xiaren xr 鲜虾仁", "肉禽蛋海鲜", "份", 100, 85, 18, 0.9, 1;
    "bai_zhuo_xia", "白灼虾", "baizhuoxia bzx 水煮虾 基围虾", "肉禽蛋海鲜", "份", 100, 99, 24, 0.2, 0.3;
    "you_yu", "鱿鱼", "youyu yy 鲜鱿", "肉禽蛋海鲜", "份", 100, 92, 15.6, 3.1, 1.4;
    "ge_li", "蛤蜊", "geli gl 花甲 花蛤", "肉禽蛋海鲜", "份", 100, 62, 10.1, 2.8, 1.1;
    "pang_xie", "螃蟹", "pangxie px 大闸蟹", "肉禽蛋海鲜", "只", 80, 103, 17.5, 2.3, 2.6;

    // 食堂小碗菜
    "fan_qie_chao_dan", "番茄炒蛋", "fanqiechaodan fqcd 西红柿炒鸡蛋 西红柿炒蛋 番茄炒鸡蛋 xihongshichaodan xihongshichaojidan xhscjd", "食堂小碗菜", "份", 180, 104, 5.6, 4.2, 7.2;
    "qing_jiao_chao_dan", "青椒炒蛋", "qingjiaochaodan qjcd 辣椒炒鸡蛋", "食堂小碗菜", "份", 150, 136, 7.8, 3.6, 10;
    "zheng_shui_dan", "蒸水蛋", "zhengshuidan zsd 鸡蛋羹 蒸蛋", "食堂小碗菜", "碗", 150, 71, 6, 1.6, 4.5;
    "jiu_cai_chao_ji_dan", "韭菜炒鸡蛋", "jiucaichaojidan jccjd 韭菜炒蛋", "食堂小碗菜", "份", 150, 142, 8, 3, 11;
    "gong_bao_ji_ding", "宫保鸡丁", "gongbaojiding gbjd 宫爆鸡丁", "食堂小碗菜", "份", 150, 184, 13.4, 8.4, 10.7;
    "yu_xiang_rou_si", "鱼香肉丝", "yuxiangrousi yxrs 鱼香炒肉丝", "食堂小碗菜", "份", 150, 167, 9.5, 12, 9;
    "hui_guo_rou", "回锅肉", "huiguorou hgr 蒜苗回锅肉", "食堂小碗菜", "份", 150, 296, 10.2, 7.1, 25.2;
    "nong_jia_xiao_chao_rou", "农家小炒肉", "nongjiaxiaochaorou njxcr 辣椒炒肉 小炒肉", "食堂小碗菜", "份", 150, 219, 12, 5.4, 16.6;
    "qing_jiao_rou_si", "青椒肉丝", "qingjiaorousi qjrs 青椒炒肉", "食堂小碗菜", "份", 150, 143, 11.5, 5, 8.6;
    "mu_xu_rou", "木须肉", "muxurou mxr 木樨肉", "食堂小碗菜", "份", 150, 148, 10.3, 4.7, 9.8;
    "hong_shao_rou", "红烧肉", "hongshaorou hsr 东坡肉", "食堂小碗菜", "份", 100, 385, 13.8, 7.6, 33.3;
    "tang_cu_li_ji", "糖醋里脊", "tangculiji tclj 糖醋肉", "食堂小碗菜", "份", 150, 252, 12, 24, 12;
    "tang_cu_pai_gu", "糖醋排骨", "tangcupaigu tcpg 糖排", "食堂小碗菜", "份", 120, 285, 16, 14, 18.3;
    "tu_dou_shao_niu_rou", "土豆烧牛肉", "tudoushaoniurou tdsnr 土豆炖牛腩", "食堂小碗菜", "份", 180, 146, 10.2, 10.6, 7;
    "fan_qie_niu_nan", "番茄牛腩", "fanqieniunan fqnn 西红柿炖牛腩", "食堂小碗菜", "份", 180, 135, 11, 5, 7.9;
    "yang_cong_chao_niu_rou", "洋葱炒牛肉", "yangcongchaoniurou yccnr 洋葱牛柳", "食堂小碗菜", "份", 150, 158, 14, 6, 8.7;
    "hei_jiao_niu_liu", "黑椒牛柳", "heijiaoniuliu hjnl 黑椒牛肉", "食堂小碗菜", "份", 150, 176, 15.3, 6.2, 10;
    "huang_men_ji", "黄焖鸡", "huangmenji hmj 香菇焖鸡", "食堂小碗菜", "份", 200, 169, 13.6, 7.1, 9.6;
    "tu_dou_shao_ji", "土豆烧鸡", "tudoushaoji tdsj 土豆炖鸡", "食堂小碗菜", "份", 180, 151, 11, 10, 7.4;
    "la_zi_ji", "辣子鸡", "laziji lzj 辣子鸡丁", "食堂小碗菜", "份", 130, 258, 18, 8.4, 17;
    "ke_le_ji_chi", "可乐鸡翅", "kelejichi kljc 红烧鸡翅", "食堂小碗菜", "份", 100, 228, 17.5, 8, 14;
    "qing_zheng_lu_yu", "清蒸鲈鱼", "qingzhengluyu qzly 清蒸鱼", "食堂小碗菜", "份", 120, 121, 18.6, 1.4, 4.5;
    "suan_cai_yu", "酸菜鱼", "suancaiyu scy 酸汤鱼片", "食堂小碗菜", "碗", 200, 126, 12.2, 3, 7.2;
    "shui_zhu_yu", "水煮鱼", "shuizhuyu szy 水煮鱼片", "食堂小碗菜", "碗", 180, 176, 12.5, 4.4, 12;
    "xia_ren_chao_dan", "虾仁炒蛋", "xiarenchaodan xrcd 滑蛋虾仁", "食堂小碗菜", "份", 150, 151, 13.1, 2, 10;
    "ma_po_dou_fu", "麻婆豆腐", "mapodoufu mpdf 麻辣豆腐", "食堂小碗菜", "份", 180, 127, 7, 5.6, 8.5;
    "jia_chang_dou_fu", "家常豆腐", "jiachangdoufu jcdf 红烧豆腐", "食堂小碗菜", "份", 150, 142, 9, 6.4, 9;
    "rou_mo_qie_zi", "肉末茄子", "roumoqiezi rmqz 肉沫茄子", "食堂小碗菜", "份", 150, 156, 5.5, 8.2, 11.3;
    "yu_xiang_qie_zi", "鱼香茄子", "yuxiangqiezi yxqz 鱼香茄条", "食堂小碗菜", "份", 150, 152, 2.8, 12.5, 10.1;
    "di_san_xian", "地三鲜", "disanxian dsx 东北地三鲜", "食堂小碗菜", "份", 150, 138, 2.5, 14, 8;
    "suan_la_tu_dou_si", "酸辣土豆丝", "suanlatudousi sltds 清炒土豆丝", "食堂小碗菜", "份", 150, 112, 2.1, 15.7, 4.6;
    "gan_bian_si_ji_dou", "干煸四季豆", "ganbiansijidou gbsjd 干煸豆角", "食堂小碗菜", "份", 150, 139, 4.6, 9.5, 9.1;
    "shou_si_bao_cai", "手撕包菜", "shousibaocai ssbc 炒卷心菜", "食堂小碗菜", "份", 150, 79, 1.8, 6.5, 5.1;
    "suan_rong_xi_lan_hua", "蒜蓉西兰花", "suanrongxilanhua srxlh 清炒西兰花", "食堂小碗菜", "份", 150, 77, 4, 5.2, 4.5;
    "qing_chao_shi_shu", "清炒时蔬", "qingchaoshishu qcss 炒青菜 清炒青菜", "食堂小碗菜", "份", 150, 65, 2, 4, 4.6;
    "hao_you_sheng_cai", "蚝油生菜", "haoyoushengcai hysc 白灼生菜", "食堂小碗菜", "份", 150, 54, 1.7, 4, 3.5;
    "xiang_gu_you_cai", "香菇油菜", "xiangguyoucai xgyc 香菇青菜", "食堂小碗菜", "份", 150, 68, 2.7, 5.2, 4.1;
    "liang_ban_huang_gua", "凉拌黄瓜", "liangbanhuanggua lbhg 拍黄瓜", "食堂小碗菜", "份", 120, 48, 1.3, 4.8, 2.6;
    "fan_qie_dan_tang", "番茄蛋汤", "fanqiedantang fqdt 西红柿鸡蛋汤", "食堂小碗菜", "碗", 250, 32, 2.3, 2, 1.7;
    "zi_cai_dan_hua_tang", "紫菜蛋花汤", "zicaidanhuatang zcdht 紫菜汤", "食堂小碗菜", "碗", 250, 25, 2.2, 1.4, 1.2;
    "dong_gua_pai_gu_tang", "冬瓜排骨汤", "dongguapaigutang dgpgt 排骨汤", "食堂小碗菜", "碗", 250, 58, 4, 2, 3.8;
    "yu_mi_hu_luo_bo_pai_gu_tang", "玉米胡萝卜排骨汤", "yumihuluobopaigutang ymhlbpgt 玉米排骨汤", "食堂小碗菜", "碗", 250, 72, 4, 6, 3.6;

    // 蔬菜菌菇
    "xi_lan_hua", "西兰花", "xilanhua xlh 绿花菜", "蔬菜菌菇", "份", 100, 36, 4.1, 4.3, 0.6;
    "hua_ye_cai", "花椰菜", "huayecai hyc 菜花 花菜", "蔬菜菌菇", "份", 100, 26, 2.1, 4.6, 0.2;
    "bo_cai", "菠菜", "bocai bc 赤根菜", "蔬菜菌菇", "份", 100, 28, 2.6, 4.5, 0.3;
    "xiao_bai_cai", "小白菜", "xiaobaicai xbc 青菜 上海青", "蔬菜菌菇", "份", 100, 17, 1.5, 2.7, 0.3;
    "da_bai_cai", "大白菜", "dabaicai dbc 娃娃菜", "蔬菜菌菇", "份", 100, 20, 1.6, 3.4, 0.2;
    "juan_xin_cai", "卷心菜", "juanxincai jxc 包菜 圆白菜", "蔬菜菌菇", "份", 100, 24, 1.5, 4.6, 0.2;
    "sheng_cai", "生菜", "shengcai sc 叶用莴苣", "蔬菜菌菇", "份", 100, 16, 1.4, 2.1, 0.4;
    "you_mai_cai", "油麦菜", "youmaicai ymc 油荬菜", "蔬菜菌菇", "份", 100, 15, 1.4, 2.1, 0.3;
    "kong_xin_cai", "空心菜", "kongxincai kxc 通菜", "蔬菜菌菇", "份", 100, 23, 2.2, 3.6, 0.3;
    "qin_cai", "芹菜", "qincai qc 西芹", "蔬菜菌菇", "份", 100, 16, 0.8, 3.1, 0.1;
    "huang_gua", "黄瓜", "huanggua hg 青瓜", "蔬菜菌菇", "根", 180, 16, 0.8, 2.9, 0.2;
    "xi_hong_shi", "西红柿", "xihongshi xhs 番茄 fanqie", "蔬菜菌菇", "个", 150, 18, 0.9, 3.9, 0.2;
    "hu_luo_bo", "胡萝卜", "huluobo hlb 红萝卜", "蔬菜菌菇", "根", 100, 39, 1, 8.8, 0.2;
    "bai_luo_bo", "白萝卜", "bailuobo blb 萝卜", "蔬菜菌菇", "份", 100, 23, 0.9, 5, 0.1;
    "nan_gua", "南瓜", "nangua ng 蒸南瓜", "蔬菜菌菇", "份", 150, 23, 0.7, 5.3, 0.1;
    "dong_gua", "冬瓜", "donggua dg 白瓜", "蔬菜菌菇", "份", 100, 12, 0.4, 2.6, 0.2;
    "qie_zi", "茄子", "qiezi qz 长茄", "蔬菜菌菇", "份", 100, 23, 1.1, 4.9, 0.2;
    "qing_jiao", "青椒", "qingjiao qj 甜椒", "蔬菜菌菇", "个", 80, 22, 1, 5, 0.2;
    "yang_cong", "洋葱", "yangcong yc 洋葱头", "蔬菜菌菇", "份", 100, 40, 1.1, 9.3, 0.1;
    "lian_ou", "莲藕", "lianou lo 藕片", "蔬菜菌菇", "份", 100, 74, 2.6, 17, 0.1;
    "lv_dou_ya", "绿豆芽", "lvdouya ldy 豆芽", "蔬菜菌菇", "份", 100, 18, 2.1, 2.9, 0.1;
    "xiang_gu", "香菇", "xianggu xg 鲜香菇", "蔬菜菌菇", "份", 100, 26, 2.2, 5.2, 0.3;
    "jin_zhen_gu", "金针菇", "jinzhengu jzg 金菇", "蔬菜菌菇", "份", 100, 32, 2.4, 6, 0.4;
    "xing_bao_gu", "杏鲍菇", "xingbaogu xbg 刺芹侧耳", "蔬菜菌菇", "份", 100, 35, 1.3, 8.3, 0.1;
    "hei_mu_er", "黑木耳", "heimuer hme 泡发木耳", "蔬菜菌菇", "份", 100, 27, 1.5, 6, 0.2;
    "hai_dai", "海带", "haidai hd 海带丝", "蔬菜菌菇", "份", 100, 16, 1.2, 2.1, 0.1;

    // 水果
    "ping_guo", "苹果", "pingguo pg 红富士", "水果", "个", 180, 53, 0.4, 13.7, 0.2;
    "xiang_jiao", "香蕉", "xiangjiao xj 香蕉肉", "水果", "根", 100, 93, 1.4, 22, 0.2;
    "cheng_zi", "橙子", "chengzi cz 甜橙", "水果", "个", 150, 48, 0.8, 11, 0.2;
    "ju_zi", "橘子", "juzi jz 桔子 蜜橘", "水果", "个", 100, 45, 0.8, 10.2, 0.2;
    "da_ju_zi", "大橘子", "dajuzi djz 耙耙柑 丑橘 沃柑 较大橘子", "水果", "个", 160, 46, 0.8, 10.8, 0.2;
    "li", "梨", "li l 雪梨 鸭梨", "水果", "个", 200, 51, 0.3, 13.1, 0.1;
    "xi_gua", "西瓜", "xigua xg 西瓜瓤", "水果", "块", 250, 31, 0.5, 7.6, 0.1;
    "pu_tao", "葡萄", "putao pt 提子", "水果", "份", 100, 45, 0.4, 10.3, 0.3;
    "cao_mei", "草莓", "caomei cm 士多啤梨", "水果", "份", 150, 32, 0.7, 7.7, 0.3;
    "lan_mei", "蓝莓", "lanmei lm 鲜蓝莓", "水果", "盒", 125, 57, 0.7, 14.5, 0.3;
    "mi_hou_tao", "猕猴桃", "mihoutao mht 奇异果", "水果", "个", 90, 61, 0.8, 14.5, 0.6;
    "mang_guo", "芒果", "mangguo mg 芒果肉", "水果", "个", 150, 60, 0.8, 15, 0.4;
    "bo_luo", "菠萝", "boluo bl 凤梨", "水果", "份", 150, 44, 0.5, 10.8, 0.1;
    "huo_long_guo", "火龙果", "huolongguo hlg 红心火龙果", "水果", "个", 250, 55, 1.1, 13, 0.2;
    "tao_zi", "桃子", "taozi tz 水蜜桃", "水果", "个", 150, 42, 0.9, 10.1, 0.2;
    "you_zi", "柚子", "youzi yz 蜜柚", "水果", "瓣", 100, 42, 0.8, 9.5, 0.2;
    "niu_you_guo", "牛油果", "niuyouguo nyg 鳄梨", "水果", "个", 130, 160, 2, 8.5, 14.7;
    "sheng_nv_guo", "圣女果", "shengnvguo sng 小番茄 小西红柿", "水果", "份", 100, 25, 1, 5.8, 0.2;
    "ha_mi_gua", "哈密瓜", "hamigua hmg 甜瓜", "水果", "份", 150, 34, 0.5, 7.9, 0.1;
    "ying_tao", "樱桃", "yingtao yt 小樱桃", "水果", "份", 100, 63, 1.1, 16, 0.2;
    "che_li_zi", "车厘子", "chelizi clz 大樱桃 樱桃", "水果", "份", 100, 63, 1.1, 16, 0.2;
    "liu_lian", "榴莲", "liulian ll 榴莲肉", "水果", "块", 100, 147, 1.5, 27, 5.3;

    // 饮品咖啡
    "bai_kai_shui", "白开水", "baikaishui bks 矿泉水", "饮品咖啡", "杯", 250, 0, 0, 0, 0;
    "mei_shi_ka_fei", "美式咖啡", "meishikafei mskf 黑咖啡 冰美式 americano coffee", "饮品咖啡", "杯", 300, 2, 0.2, 0.2, 0;
    "na_tie_ka_fei", "拿铁咖啡", "natiekafei ntkf 拿铁 latte", "饮品咖啡", "杯", 300, 55, 3, 4.5, 2.8;
    "sheng_ye_na_tie", "生椰拿铁", "shengyenatie synt 椰乳咖啡", "饮品咖啡", "杯", 350, 77, 1.3, 8.8, 4.1;
    "ka_bu_qi_nuo", "卡布奇诺", "kabuqinuo kbqn 奶泡咖啡 cappuccino", "饮品咖啡", "杯", 250, 47, 2.7, 4, 2.2;
    "mo_ka_ka_fei", "摩卡咖啡", "mokakafei mkkf 摩卡 mocha", "饮品咖啡", "杯", 300, 85, 3, 11, 3.2;
    "lv_cha", "绿茶", "lvcha lc 无糖绿茶", "饮品咖啡", "杯", 300, 1, 0.1, 0.1, 0;
    "wu_long_cha", "乌龙茶", "wulongcha wlc 无糖乌龙茶", "饮品咖啡", "杯", 300, 0, 0, 0, 0;
    "bing_hong_cha", "冰红茶", "binghongcha bhc 柠檬红茶", "饮品咖啡", "瓶", 500, 38, 0, 9.5, 0;
    "zhen_zhu_nai_cha", "珍珠奶茶", "zhenzhunaicha zznc 奶茶 波霸奶茶 naicha", "饮品咖啡", "杯", 500, 92, 1.2, 16, 2.6;
    "xian_nai_cha", "鲜奶茶", "xiannaicha xnc 红茶拿铁", "饮品咖啡", "杯", 400, 63, 2, 9.5, 1.9;
    "ke_le", "可乐", "kele kl 可口可乐", "饮品咖啡", "罐", 330, 42, 0, 10.6, 0;
    "wu_tang_ke_le", "无糖可乐", "wutangkele wtkl 零度可乐", "饮品咖啡", "罐", 330, 0, 0, 0, 0;
    "cheng_zhi", "橙汁", "chengzhi cz 鲜榨橙汁", "饮品咖啡", "杯", 250, 45, 0.7, 10.4, 0.2;
    "ye_zi_shui", "椰子水", "yezishui yzs 椰青水", "饮品咖啡", "杯", 250, 19, 0.7, 3.7, 0.2;
    "yun_dong_yin_liao", "运动饮料", "yundongyinliao ydyl 电解质饮料", "饮品咖啡", "瓶", 500, 25, 0, 6.2, 0;
    "pi_jiu", "啤酒", "pijiu pj 啤酒饮料", "饮品咖啡", "罐", 330, 43, 0.5, 3.6, 0;

    // 坚果零食
    "hua_sheng_mi", "花生米", "huashengmi hsm 花生仁", "坚果零食", "份", 25, 574, 24.8, 21.7, 44.3;
    "he_tao_ren", "核桃仁", "hetaoren htr 核桃", "坚果零食", "份", 20, 654, 15.2, 13.7, 65.2;
    "ba_dan_mu", "巴旦木", "badanmu bdm 扁桃仁", "坚果零食", "份", 25, 579, 21.2, 21.6, 49.9;
    "yao_guo", "腰果", "yaoguo yg 腰果仁", "坚果零食", "份", 25, 553, 18.2, 30.2, 43.8;
    "kai_xin_guo", "开心果", "kaixinguo kxg 开心果仁", "坚果零食", "份", 25, 562, 20.2, 27.5, 45.3;
    "kui_hua_zi", "葵花籽", "kuihuazi khz 瓜子仁", "坚果零食", "份", 25, 584, 20.8, 20, 51.5;
    "mei_ri_jian_guo", "每日坚果", "meirijianguo mrjg 混合坚果", "坚果零食", "袋", 25, 536, 14, 33, 39;
    "tang_chao_li_zi", "糖炒栗子", "tangchaolizi tclz 板栗", "坚果零食", "份", 100, 214, 4.8, 46, 1.5;
    "pu_tao_gan", "葡萄干", "putaogan ptg 提子干", "坚果零食", "份", 30, 299, 3.1, 79, 0.5;
    "hong_zao_gan", "红枣干", "hongzaogan hzg 干枣", "坚果零食", "份", 25, 276, 3.2, 67.8, 0.5;
    "hei_qiao_ke_li", "黑巧克力", "heiqiaokeli hqkl 黑巧", "坚果零食", "块", 15, 598, 7.8, 45.9, 42.6;
    "niu_nai_qiao_ke_li", "牛奶巧克力", "niunaiqiaokeli nnqkl 牛奶巧克力块", "坚果零食", "块", 20, 535, 7.7, 59, 29.7;
    "shu_pian", "薯片", "shupian sp 土豆片", "坚果零食", "包", 50, 536, 7, 53, 35;
    "su_da_bing_gan", "苏打饼干", "sudabinggan sdbg 梳打饼", "坚果零食", "片", 10, 466, 9, 69, 17;
    "qu_qi_bing_gan", "曲奇饼干", "quqibinggan qqbg 黄油曲奇", "坚果零食", "块", 15, 502, 6.5, 64, 24.5;
    "dan_huang_su", "蛋黄酥", "danhuangsu dhs 蛋黄糕", "坚果零食", "个", 60, 405, 8.2, 50, 19;
    "dan_ta", "蛋挞", "danta dt 葡式蛋挞", "坚果零食", "个", 55, 375, 6, 29, 26;
    "bing_qi_lin", "冰淇淋", "bingqilin bql 雪糕 冰激凌", "坚果零食", "份", 80, 207, 3.5, 24, 11;
    "rou_song", "肉松", "rousong rs 猪肉松", "坚果零食", "份", 20, 396, 23, 42, 15;
    "niu_rou_gan", "牛肉干", "niurougan nrg 风干牛肉", "坚果零食", "份", 30, 340, 45, 13, 12;
};

fn relevance(food: &BuiltinFood, query: &str) -> Option<u8> {
    if food.name == query {
        return Some(0);
    }
    let mut aliases = food.aliases.split_whitespace();
    if aliases.clone().any(|word| word == query) {
        Some(1)
    } else if food.name.starts_with(query) || aliases.clone().any(|word| word.starts_with(query)) {
        Some(2)
    } else if food.name.contains(query) || aliases.any(|word| word.contains(query)) {
        Some(3)
    } else if food.category.contains(query) {
        Some(4)
    } else {
        None
    }
}

/// Search by Chinese name, synonym, full pinyin, initials or category.
/// Ties and empty queries preserve catalogue order.
#[must_use]
pub fn search_builtin_foods(query: &str, limit: usize) -> Vec<&'static BuiltinFood> {
    let query = query
        .split_whitespace()
        .collect::<String>()
        .to_ascii_lowercase();
    if query.is_empty() || limit == 0 {
        return BUILTIN_FOODS.iter().take(limit).collect();
    }
    let mut matches: Vec<_> = BUILTIN_FOODS
        .iter()
        .filter_map(|food| Some((relevance(food, &query)?, food)))
        .collect();
    matches.sort_by_key(|&(rank, _)| rank);
    matches
        .into_iter()
        .take(limit)
        .map(|(_, food)| food)
        .collect()
}
