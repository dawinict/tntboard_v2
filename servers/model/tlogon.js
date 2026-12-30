import mondb from '../db/dbconn.js' ;

const tlogon = {
    /**
     * 로그인 process
     */
    getUser : async (args) => {
      const ip = args.ip;
      const usrid = Buffer.from(args.body.usrid.substring(1), 'base64').toString('utf8');
      const pass = Buffer.from(args.body.pass.substring(2), 'base64').toString('utf8');
      let rows = await mondb.query("select if( PASSWORD(?) = pass1, 1,0) chk, admin, if(? like host,1,0) hg, apps, pkey FROM tuser where usrid = ? " ,[pass, ip, usrid]);
      return rows;
    },

    /** 지금 관리자인지 (tuser.admin = 1). 저장 요청마다 ../middle/adminOnly.js 가 확인 */
    isAdmin : async (pkey) => {
      const rows = await mondb.query("select admin from tuser where pkey = ?", [pkey]);
      return Number(rows[0]?.admin) === 1;
    },

    setPass : async (args) => {
      const opass = Buffer.from(args.body.opass.substring(2), 'base64').toString('utf8');
      const pass = Buffer.from(args.body.pass.substring(2), 'base64').toString('utf8');
      const usrid = Buffer.from(args.body.usrid.substring(1), 'base64').toString('utf8');
      const rows = await mondb.query( "select if( PASSWORD(?) = pass1, 1,0) c1, if(? like host,1,0) c2 FROM tuser where usrid = ? " , [opass, args.ip, usrid]);
      console.log(args.ip);
      console.log("rows[0].c1 : " + rows[0].c1 + " rows[0].c2 : " + rows[0].c2 );
      if(rows[0].c1 == 1 && rows[0].c2 == 1){
        await mondb.query(" update tuser set pass1 =  PASSWORD(?)  where usrid = ?  " , [pass, usrid]);
        return 1;
      }
      return 0;
    },

}
 
export default tlogon ;
