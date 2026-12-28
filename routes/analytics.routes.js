'use strict';
const {requirePermission}=require('../middleware/admin-auth');
const {getAnalytics}=require('../services/analytics');
function mountAnalytics(router,client,authenticate){
  router.get('/api/v1/admin/analytics',authenticate,requirePermission('analytics'),async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    try{res.json({data:await getAnalytics(client,req.query)});}
    catch(e){
      if(e.status===400)return res.status(400).json({error:{code:'INVALID_PERIOD',message:e.message}});
      if(['P1001','P1002','P1017','P2021','P2022','P2024','P2028'].includes(e?.code))return res.status(503).json({error:{code:'ANALYTICS_UNAVAILABLE',message:'Аналитика временно недоступна.'}});
      next(e);
    }
  });
}
module.exports={mountAnalytics};
